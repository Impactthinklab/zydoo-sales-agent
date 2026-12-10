import { db } from './supabase';
import { env } from './env';
import type { Prospect, Settings } from './types';
import { unsubscribeUrl } from './crypto';

// ---------- Settings ----------

export async function getSettings(): Promise<Settings> {
  const { data, error } = await db().from('settings').select('*').eq('id', 1).single();
  if (error) throw error;
  return data as Settings;
}

// ---------- Audit + runs ----------

export async function audit(actor: string, action: string, entity?: string, entityId?: string, details?: unknown) {
  await db().from('audit_log').insert({ actor, action, entity, entity_id: entityId, details: details ?? null });
}

export async function startRun(job: string) {
  const { data } = await db().from('agent_runs').insert({ job }).select('id').single();
  return data!.id as number;
}

export async function finishRun(id: number, status: 'ok' | 'error' | 'skipped', summary: unknown, error?: string) {
  await db().from('agent_runs').update({ status, summary, error: error ?? null, finished_at: new Date().toISOString() }).eq('id', id);
}

// ---------- Alerts ----------

export async function notify(text: string) {
  const token = env.telegramToken();
  const chat = env.telegramChatId();
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
  } catch (e) {
    console.error('telegram failed', e);
  }
}

// ---------- Kill switch ----------

export async function pauseAgent(actor: string, reason: string) {
  await db().from('settings').update({ agent_enabled: false, paused_reason: reason }).eq('id', 1);
  await audit(actor, 'agent_paused', 'settings', '1', { reason });
  await notify(`⏸ Zydoo agent paused: ${reason}`);
}

// ---------- Sending window ----------

export function localParts(tz: string, d = new Date()) {
  let zone = tz;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    zone = 'Asia/Singapore';
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(d);
  const wd = parts.find((p) => p.type === 'weekday')!.value;
  const hour = Number(parts.find((p) => p.type === 'hour')!.value) % 24;
  const day = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[wd] as number;
  return { day, hour };
}

export function inSendWindow(s: Settings, tz?: string | null) {
  const { day, hour } = localParts(tz || s.default_timezone);
  return s.send_days.includes(day) && hour >= s.window_start_hour && hour < s.window_end_hour;
}

// ---------- Compliance + composition ----------

/** Singapore Spam Control Act: unsolicited bulk commercial email subjects must start with "<ADV> ". */
export function complianceSubject(p: Prospect, subject: string) {
  const clean = subject.replace(/^\s*<ADV>\s*/i, '').trim();
  return p.consent === 'cold' ? `<ADV> ${clean}` : clean;
}

export function trackedLink(s: Settings, step: string) {
  const u = new URL(s.website_url);
  u.searchParams.set('utm_source', 'zydoo-agent');
  u.searchParams.set('utm_medium', 'email');
  u.searchParams.set('utm_campaign', 'outreach');
  u.searchParams.set('utm_content', step);
  return u.toString();
}

export function composeBody(p: Prospect, s: Settings, body: string, step: string) {
  const link = trackedLink(s, step);
  let text = body.trim();
  text = text.includes('[LINK]') ? text.replaceAll('[LINK]', link) : `${text}\n\n${link}`;
  const footer = [
    '',
    `${s.persona_name}`,
    `${s.sender_title} | Zydoo`,
    s.website_url,
    '',
    '--',
    s.physical_address,
    `Don't want to hear from us? Unsubscribe in one click: ${unsubscribeUrl(p.id)}`,
  ].join('\n');
  return `${text}\n${footer}`;
}

export async function isSuppressed(email: string) {
  const { data } = await db().from('suppression').select('email').eq('email', email.toLowerCase()).maybeSingle();
  return !!data;
}

export async function suppress(email: string, reason: string) {
  await db().from('suppression').upsert({ email: email.toLowerCase(), reason });
}
