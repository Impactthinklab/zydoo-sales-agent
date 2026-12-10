import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { env } from './env';

function key(label: string): Buffer {
  return createHash('sha256').update(`${label}:${env.appSecret()}`).digest();
}

/** AES-256-GCM encryption for the Gmail refresh token stored in Supabase. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('token'), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(payload: string): string {
  const [iv, tag, enc] = payload.split('.').map((s) => Buffer.from(s, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key('token'), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/** Signed token so unsubscribe links can't be forged or enumerated. */
export function signId(id: string, purpose = 'unsub'): string {
  return createHmac('sha256', key(purpose)).update(id).digest('base64url').slice(0, 32);
}

export function verifyId(id: string, sig: string, purpose = 'unsub'): boolean {
  const expected = Buffer.from(signId(id, purpose));
  const given = Buffer.from(sig || '');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Link shown in the email footer (opens a confirmation page). */
export function unsubscribeUrl(prospectId: string): string {
  return `${env.appUrl()}/unsubscribe?p=${prospectId}&t=${signId(prospectId)}`;
}

/** Target of the List-Unsubscribe header (RFC 8058 one-click POST from Gmail/Yahoo). */
export function unsubscribeApiUrl(prospectId: string): string {
  return `${env.appUrl()}/api/unsubscribe?p=${prospectId}&t=${signId(prospectId)}`;
}

/** Constant-time check of the cron secret (Bearer header). */
export function checkCronAuth(req: Request): boolean {
  const header = req.headers.get('authorization') || '';
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ''));
  const expected = Buffer.from(env.cronSecret());
  return given.length === expected.length && timingSafeEqual(given, expected);
}
