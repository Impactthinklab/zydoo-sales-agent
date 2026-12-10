import { env } from './env';
import { db } from './supabase';
import { decrypt, encrypt } from './crypto';

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'openid',
  'email',
];
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// ---------- OAuth ----------

export function redirectUri() {
  return `${env.appUrl()}/api/gmail/callback`;
}

export function authUrl(state: string) {
  const p = new URLSearchParams({
    client_id: env.googleClientId(),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    login_hint: env.senderEmail(),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeCode(code: string) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.googleClientId(),
      client_secret: env.googleClientSecret(),
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
    }),
  });
  const json = await res.json();
  if (!res.ok || !json.refresh_token) throw new Error(`Google token exchange failed: ${json.error_description || json.error || res.status}`);
  const profile = await fetch(`${API}/profile`, { headers: { authorization: `Bearer ${json.access_token}` } }).then((r) => r.json());
  const email = String(profile.emailAddress || '').toLowerCase();
  if (email !== env.senderEmail().toLowerCase()) {
    throw new Error(`Signed in as ${email || 'unknown'}. Please connect ${env.senderEmail()}.`);
  }
  await db().from('gmail_connection').upsert({
    id: 1,
    email,
    refresh_token_enc: encrypt(json.refresh_token),
    updated_at: new Date().toISOString(),
  });
  return email;
}

let cached: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const { data } = await db().from('gmail_connection').select('refresh_token_enc').eq('id', 1).maybeSingle();
  if (!data) throw new Error('Gmail is not connected. Open Settings and click "Connect mailbox".');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: decrypt(data.refresh_token_enc),
      client_id: env.googleClientId(),
      client_secret: env.googleClientSecret(),
      grant_type: 'refresh_token',
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Gmail token refresh failed: ${json.error_description || json.error}. Reconnect the mailbox in Settings.`);
  cached = { token: json.access_token, exp: Date.now() + json.expires_in * 1000 };
  return cached.token;
}

async function gmail<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`Gmail API ${path} failed: ${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

export async function isConnected() {
  const { data } = await db().from('gmail_connection').select('email, updated_at, last_checked_at').eq('id', 1).maybeSingle();
  return data;
}

// ---------- Sending ----------

function encodeHeader(v: string) {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}

export type OutMail = {
  to: string;
  fromName: string;
  subject: string;
  text: string;
  html?: string;
  unsubscribeUrl?: string;
  inReplyTo?: string | null;
  threadId?: string | null;
};

const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');

export function buildMime(m: OutMail): string {
  const headers = [
    `From: ${encodeHeader(m.fromName)} <${env.senderEmail()}>`,
    `To: ${m.to}`,
    `Subject: ${encodeHeader(m.subject)}`,
    'MIME-Version: 1.0',
  ];
  if (m.inReplyTo) headers.push(`In-Reply-To: ${m.inReplyTo}`, `References: ${m.inReplyTo}`);
  if (m.unsubscribeUrl) {
    // RFC 8058 one-click unsubscribe (required by Gmail/Yahoo for marketing mail)
    headers.push(
      `List-Unsubscribe: <${m.unsubscribeUrl}>, <mailto:${env.senderEmail()}?subject=unsubscribe>`,
      'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
    );
  }
  if (!m.html) {
    headers.push('Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
    return `${headers.join('\r\n')}\r\n\r\n${b64(m.text)}`;
  }
  const boundary = `zydoo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
  return [
    headers.join('\r\n'),
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(m.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    b64(m.html),
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

export async function send(m: OutMail): Promise<{ id: string; threadId: string; rfcMessageId: string | null }> {
  const raw = Buffer.from(buildMime(m)).toString('base64url');
  const sent = await gmail<{ id: string; threadId: string }>('/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw, ...(m.threadId ? { threadId: m.threadId } : {}) }),
  });
  let rfcMessageId: string | null = null;
  try {
    const meta = await gmail(`/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
    rfcMessageId = header(meta.payload, 'Message-ID');
  } catch {
    /* non-fatal: only affects threading of follow-ups */
  }
  return { ...sent, rfcMessageId };
}

// ---------- Reading ----------

export async function listInbox(query: string, max = 50): Promise<string[]> {
  const res = await gmail<{ messages?: { id: string }[] }>(`/messages?q=${encodeURIComponent(query)}&maxResults=${max}`);
  return (res.messages || []).map((m) => m.id);
}

export async function getMessage(id: string, format: 'full' | 'metadata' = 'full') {
  const extra = format === 'metadata' ? '&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Message-ID' : '';
  return gmail(`/messages/${id}?format=${format}${extra}`);
}

export function header(payload: any, name: string): string | null {
  const h = (payload?.headers || []).find((x: any) => x.name.toLowerCase() === name.toLowerCase());
  return h ? h.value : null;
}

export function emailFrom(fromHeader: string | null): string {
  const m = (fromHeader || '').match(/<([^>]+)>/);
  return (m ? m[1] : fromHeader || '').trim().toLowerCase();
}

function decodePart(data?: string) {
  return data ? Buffer.from(data, 'base64url').toString('utf8') : '';
}

export function bodyText(payload: any): string {
  const parts: any[] = [];
  const walk = (p: any) => {
    if (!p) return;
    parts.push(p);
    (p.parts || []).forEach(walk);
  };
  walk(payload);
  const plain = parts.find((p) => p.mimeType === 'text/plain' && p.body?.data);
  if (plain) return decodePart(plain.body.data);
  const html = parts.find((p) => p.mimeType === 'text/html' && p.body?.data);
  if (html)
    return decodePart(html.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>|<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&');
  return decodePart(payload?.body?.data);
}

/** Drops the quoted original so Claude sees only what the prospect wrote. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line) || /^From:\s.+/.test(line) || /^>/.test(line)) break;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 6000);
}

// ---------- Labels ----------

const labelCache = new Map<string, string>();

export async function labelMessage(messageId: string, labelName: string) {
  try {
    let id = labelCache.get(labelName);
    if (!id) {
      const { labels } = await gmail<{ labels: { id: string; name: string }[] }>('/labels');
      id = labels.find((l) => l.name === labelName)?.id;
      if (!id) {
        const created = await gmail<{ id: string }>('/labels', {
          method: 'POST',
          body: JSON.stringify({ name: labelName, labelListVisibility: 'labelShow', messageListVisibility: 'show' }),
        });
        id = created.id;
      }
      labelCache.set(labelName, id);
    }
    await gmail(`/messages/${messageId}/modify`, { method: 'POST', body: JSON.stringify({ addLabelIds: [id] }) });
  } catch (e) {
    console.error('label failed', e);
  }
}
