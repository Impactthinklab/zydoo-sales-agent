import { db } from './supabase';
import { env } from './env';
import type { Prospect, Settings } from './types';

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

/**
 * Singapore Spam Control Act: unsolicited commercial email sent *in bulk* must start with "<ADV> ".
 * "Bulk" = more than 100 similar messages in 24 hours, 1,000 in 30 days or 10,000 in a year.
 * The label is applied when the setting is on, or automatically whenever the daily cap could cross those thresholds.
 */
export function needsAdvLabel(s: Settings) {
  return s.adv_label || s.daily_cap > 33;
}

export function complianceSubject(p: Prospect, s: Settings, subject: string) {
  const clean = subject.replace(/^\s*<ADV>\s*/i, '').trim();
  return p.consent === 'cold' && needsAdvLabel(s) ? `<ADV> ${clean}` : clean;
}

export async function isSuppressed(email: string) {
  const { data } = await db().from('suppression').select('email').eq('email', email.toLowerCase()).maybeSingle();
  return !!data;
}

export async function suppress(email: string, reason: string) {
  await db().from('suppression').upsert({ email: email.toLowerCase(), reason });
}
