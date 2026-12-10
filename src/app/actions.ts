'use server';

import Papa from 'papaparse';
import { randomBytes } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/supabase';
import { audit, pauseAgent, suppress } from '@/lib/ops';
import { sendApprovedReply } from '@/lib/agent';
import * as gmail from '@/lib/gmail';
import { composeHtml, composeText } from '@/lib/template';
import { getSettings } from '@/lib/ops';
import type { Prospect } from '@/lib/types';
import { authClient } from '@/lib/supabase';
import { env } from '@/lib/env';
import { STATUSES } from '@/lib/types';

// ---------- Kill switch ----------

export async function setAgentEnabled(formData: FormData) {
  const actor = await requireAdmin();
  const enable = formData.get('enable') === 'true';
  if (enable) {
    await db().from('settings').update({ agent_enabled: true, paused_reason: null }).eq('id', 1);
    await audit(actor, 'agent_resumed', 'settings', '1');
  } else {
    await pauseAgent(actor, 'Paused manually from the dashboard');
  }
  revalidatePath('/', 'layout');
}

// ---------- Approvals ----------

export async function approveEmail(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get('id'));
  const subject = String(formData.get('subject') || '').trim();
  const body = String(formData.get('body') || '').trim();
  const { data: row } = await db().from('emails').select('kind, status, subject').eq('id', id).single();
  if (!row || row.status !== 'pending_approval') redirect('/approvals?msg=Already+handled');
  try {
    if (row.kind === 'reply') {
      await sendApprovedReply(id, actor, subject, body);
    } else {
      // Outreach emails keep the compliance prefix even if it was edited out.
      const fixed = row.subject?.startsWith('<ADV> ') && !subject.startsWith('<ADV> ') ? `<ADV> ${subject.replace(/^<ADV>\s*/i, '')}` : subject;
      await db()
        .from('emails')
        .update({ status: 'approved', subject: fixed, body_text: body, approved_by: actor, approved_at: new Date().toISOString() })
        .eq('id', id);
      await audit(actor, 'outreach_approved', 'email', id);
    }
  } catch (e: any) {
    redirect(`/approvals?err=${encodeURIComponent(e.message)}`);
  }
  revalidatePath('/approvals');
  redirect(`/approvals?msg=${row.kind === 'reply' ? 'Reply+sent' : 'Approved.+It+will+send+in+the+next+window'}`);
}

/** Sends the draft as it currently reads in the editor to the signed-in admin, marked [TEST]. Nothing is sent to the prospect. */
export async function sendTestEmail(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get('id'));
  const subject = String(formData.get('subject') || '').trim();
  const body = String(formData.get('body') || '').trim();
  const { data: row } = await db().from('emails').select('step, kind, prospect:prospects!emails_prospect_id_fkey(*)').eq('id', id).single();
  if (!row) redirect('/approvals?err=Draft+not+found');
  const s = await getSettings();
  const p = (row as any).prospect as Prospect;
  const step = row.kind === 'reply' ? 'reply' : `step${row.step || 1}`;
  try {
    await gmail.send({
      to: actor,
      fromName: `${s.persona_name} from Zydoo`,
      subject: `[TEST] ${subject}`,
      text: composeText(p, s, body, step),
      html: composeHtml(p, s, body, step),
    });
  } catch (e: any) {
    redirect(`/approvals?err=${encodeURIComponent(e.message)}`);
  }
  await audit(actor, 'test_email_sent', 'email', id, { to: actor });
  redirect(`/approvals?msg=${encodeURIComponent(`Test sent to ${actor}. The prospect has not been emailed.`)}`);
}

export async function rejectEmail(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get('id'));
  await db().from('emails').update({ status: 'rejected', error: `Rejected by ${actor}` }).eq('id', id).eq('status', 'pending_approval');
  await audit(actor, 'draft_rejected', 'email', id);
  revalidatePath('/approvals');
  redirect('/approvals?msg=Draft+rejected');
}

export async function approveAllOutreach() {
  const actor = await requireAdmin();
  const { data } = await db()
    .from('emails')
    .update({ status: 'approved', approved_by: actor, approved_at: new Date().toISOString() })
    .eq('kind', 'sequence')
    .eq('status', 'pending_approval')
    .select('id');
  await audit(actor, 'outreach_bulk_approved', 'email', undefined, { count: data?.length || 0 });
  revalidatePath('/approvals');
  redirect(`/approvals?msg=${data?.length || 0}+outreach+emails+approved`);
}

// ---------- Prospects ----------

const pick = (row: Record<string, string>, ...keys: string[]) => {
  for (const k of Object.keys(row)) {
    const norm = k.toLowerCase().replace(/[^a-z]/g, '');
    if (keys.includes(norm) && row[k]?.trim()) return row[k].trim();
  }
  return null;
};

export async function importCsv(formData: FormData) {
  const actor = await requireAdmin();
  const file = formData.get('file') as File | null;
  const consent = formData.get('consent') === 'opted_in' ? 'opted_in' : 'cold';
  const source = String(formData.get('source') || 'CSV import').slice(0, 100);
  if (!file || file.size === 0) redirect('/prospects?err=Choose+a+CSV+file');
  if (file.size > 5_000_000) redirect('/prospects?err=File+too+large+(max+5MB)');

  const parsed = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: true });
  const { data: suppressed } = await db().from('suppression').select('email');
  const blocked = new Set((suppressed || []).map((s) => String(s.email).toLowerCase()));
  const seen = new Set<string>();
  let invalid = 0;
  let dupes = 0;
  let skippedSuppressed = 0;
  const rows: any[] = [];
  for (const r of parsed.data) {
    const email = (pick(r, 'email', 'emailaddress', 'workemail') || '').toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      invalid++;
      continue;
    }
    if (seen.has(email)) {
      dupes++;
      continue;
    }
    if (blocked.has(email)) {
      skippedSuppressed++;
      continue;
    }
    seen.add(email);
    const name = pick(r, 'name', 'fullname');
    const company = pick(r, 'company', 'organisation', 'organization', 'companyname');
    const seg = (pick(r, 'segment', 'type') || '').toLowerCase();
    rows.push({
      email,
      first_name: pick(r, 'firstname', 'first', 'givenname') || name?.split(' ')[0] || null,
      last_name: pick(r, 'lastname', 'last', 'surname', 'familyname') || (name && name.includes(' ') ? name.split(' ').slice(1).join(' ') : null),
      company,
      title: pick(r, 'title', 'jobtitle', 'role', 'position'),
      country: pick(r, 'country'),
      timezone: pick(r, 'timezone', 'tz'),
      notes: pick(r, 'notes', 'note'),
      segment: seg === 'individual' || seg === 'company' ? seg : company ? 'company' : 'individual',
      consent,
      source,
    });
  }
  let inserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await db().from('prospects').upsert(rows.slice(i, i + 500), { onConflict: 'email', ignoreDuplicates: true }).select('id');
    if (error) redirect(`/prospects?err=${encodeURIComponent(error.message)}`);
    inserted += data?.length || 0;
  }
  const existing = rows.length - inserted;
  await audit(actor, 'prospects_imported', 'prospects', undefined, { inserted, existing, invalid, dupes, skippedSuppressed, consent, source });
  revalidatePath('/', 'layout');
  redirect(
    `/prospects?msg=${encodeURIComponent(
      `Imported ${inserted} new contacts. Skipped: ${existing} already in list, ${dupes} duplicates in file, ${invalid} invalid emails, ${skippedSuppressed} unsubscribed.`,
    )}`,
  );
}

export async function updateProspect(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get('id'));
  const status = String(formData.get('status'));
  const revenue = Number(formData.get('revenue') || 0);
  const notes = String(formData.get('notes') || '');
  const segment = formData.get('segment') === 'company' ? 'company' : 'individual';
  if (!STATUSES.some((s) => s.key === status)) redirect(`/prospects/${id}?err=Invalid+status`);
  const stop = !['new', 'contacted'].includes(status);
  await db()
    .from('prospects')
    .update({ status, revenue: isFinite(revenue) ? revenue : 0, notes: notes || null, segment, ...(stop ? { next_send_at: null } : {}) })
    .eq('id', id);
  if (stop) await db().from('emails').update({ status: 'rejected', error: `Cancelled: status set to ${status}` }).eq('prospect_id', id).eq('kind', 'sequence').in('status', ['pending_approval', 'approved']);
  await audit(actor, 'prospect_updated', 'prospect', id, { status, revenue });
  revalidatePath(`/prospects/${id}`);
  redirect(`/prospects/${id}?msg=Saved`);
}

export async function suppressProspect(formData: FormData) {
  const actor = await requireAdmin();
  const id = String(formData.get('id'));
  const { data: p } = await db().from('prospects').select('email').eq('id', id).single();
  if (p) {
    await suppress(p.email, 'manual');
    await db().from('prospects').update({ status: 'unsubscribed', next_send_at: null }).eq('id', id);
    await db().from('emails').update({ status: 'rejected', error: 'Cancelled: suppressed' }).eq('prospect_id', id).in('status', ['pending_approval', 'approved']);
    await audit(actor, 'prospect_suppressed', 'prospect', id);
  }
  revalidatePath(`/prospects/${id}`);
  redirect(`/prospects/${id}?msg=Added+to+do-not-contact+list`);
}

// ---------- Settings ----------

export async function saveSettings(formData: FormData) {
  const actor = await requireAdmin();
  const num = (k: string, d: number) => {
    const v = Number(formData.get(k));
    return Number.isFinite(v) ? v : d;
  };
  const days = formData.getAll('send_days').map(Number).filter((d) => d >= 1 && d <= 7);
  const followups = String(formData.get('followup_days') || '4,10')
    .split(',')
    .map((x) => parseInt(x.trim(), 10))
    .filter((x) => x > 0)
    .slice(0, 2);
  const update = {
    daily_cap: Math.min(200, Math.max(0, num('daily_cap', 25))),
    window_start_hour: Math.min(23, Math.max(0, num('window_start_hour', 9))),
    window_end_hour: Math.min(24, Math.max(1, num('window_end_hour', 17))),
    default_timezone: String(formData.get('default_timezone') || 'Asia/Singapore'),
    send_days: days.length ? days : [1, 2, 3, 4, 5],
    followup_days: followups.length === 2 && followups[1] > followups[0] ? followups : [4, 10],
    approve_first_emails: formData.get('approve_first_emails') === 'on',
    adv_label: formData.get('adv_label') === 'on',
    persona_name: String(formData.get('persona_name') || 'Zoe').slice(0, 40),
    sender_title: String(formData.get('sender_title') || 'Sales Manager').slice(0, 80),
    physical_address: String(formData.get('physical_address') || '').slice(0, 300),
    website_url: String(formData.get('website_url') || 'https://zydoo.ai'),
    booking_url: String(formData.get('booking_url') || '') || null,
    product_brief: String(formData.get('product_brief') || '').slice(0, 4000),
    brand_rules: String(formData.get('brand_rules') || '').slice(0, 4000),
    auto_pause_bounce_rate: Math.min(0.5, Math.max(0.01, num('auto_pause_bounce_rate', 5) / 100)),
    auto_pause_unsub_rate: Math.min(0.5, Math.max(0.01, num('auto_pause_unsub_rate', 5) / 100)),
  };
  try {
    new URL(update.website_url);
  } catch {
    redirect('/settings?err=Website+URL+is+not+valid');
  }
  await db().from('settings').update(update).eq('id', 1);
  await audit(actor, 'settings_saved', 'settings', '1', update);
  revalidatePath('/', 'layout');
  redirect('/settings?msg=Settings+saved');
}

function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(14);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

/** Creates (or resets) a login for this email with a temporary password shown once on screen. */
async function issueLogin(email: string) {
  const password = tempPassword();
  const { data: list } = await db().auth.admin.listUsers({ page: 1, perPage: 1000 });
  const existing = list?.users.find((u) => u.email?.toLowerCase() === email);
  const { error } = existing
    ? await db().auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await db().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(error.message);
  await db().from('admin_users').upsert({ email, must_change_password: true });
  return password;
}

export async function addAdmin(formData: FormData) {
  const actor = await requireAdmin();
  const email = String(formData.get('email') || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) redirect('/settings?err=Enter+a+valid+email');
  let password = '';
  try {
    password = await issueLogin(email);
  } catch (e: any) {
    redirect(`/settings?err=${encodeURIComponent(e.message)}`);
  }
  await audit(actor, 'admin_added', 'admin_users', email);
  redirect(`/settings?msg=${encodeURIComponent(`Access given to ${email}. Temporary password (shown once): ${password} — they'll be asked to change it at first sign-in.`)}`);
}

export async function resetAdminPassword(formData: FormData) {
  const actor = await requireAdmin();
  const email = String(formData.get('email') || '').trim().toLowerCase();
  let password = '';
  try {
    password = await issueLogin(email);
  } catch (e: any) {
    redirect(`/settings?err=${encodeURIComponent(e.message)}`);
  }
  await audit(actor, 'admin_password_reset', 'admin_users', email);
  redirect(`/settings?msg=${encodeURIComponent(`New temporary password for ${email} (shown once): ${password}`)}`);
}

export async function changePassword(formData: FormData) {
  const actor = await requireAdmin();
  const password = String(formData.get('password') || '');
  const confirm = String(formData.get('confirm') || '');
  if (password.length < 10) redirect('/settings?err=Password+must+be+at+least+10+characters');
  if (password !== confirm) redirect('/settings?err=Passwords+do+not+match');
  const supa = await authClient();
  const { error } = await supa.auth.updateUser({ password });
  if (error) redirect(`/settings?err=${encodeURIComponent(error.message)}`);
  await db().from('admin_users').update({ must_change_password: false }).eq('email', actor);
  await audit(actor, 'password_changed', 'admin_users', actor);
  redirect('/settings?msg=Password+changed');
}

// ---------- Login ----------

export async function signInWithPassword(formData: FormData) {
  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');
  const { data: allowed } = await db().from('admin_users').select('email, must_change_password').eq('email', email).maybeSingle();
  if (!allowed) redirect('/login?error=Wrong+email+or+password');
  const supa = await authClient();
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) redirect(`/login?error=${encodeURIComponent(error.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'Wrong email or password')}`);
  redirect(allowed.must_change_password ? '/settings?msg=Welcome!+Please+set+your+own+password+below.#password' : '/');
}
