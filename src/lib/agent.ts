import { db } from './supabase';
import * as gmail from './gmail';
import { analyseReply, writeOutreach } from './claude';
import {
  audit,
  complianceSubject,
  finishRun,
  getSettings,
  inSendWindow,
  isSuppressed,
  notify,
  pauseAgent,
  startRun,
  suppress,
} from './ops';
import { unsubscribeApiUrl } from './crypto';
import { composeHtml, composeText } from './template';
import { env } from './env';
import type { EmailRow, Prospect, Settings } from './types';

const PER_RUN = 5; // spreads the daily cap across the day (cron runs every 15 min)
const MAX_PENDING_DRAFTS = 10; // in approval mode, don't generate more than this backlog
const DAY = 86_400_000;

const fromName = (s: Settings) => `${s.persona_name} from Zydoo`;

async function count(table: string, apply: (q: any) => any): Promise<number> {
  const { count: n } = await apply(db().from(table).select('*', { count: 'exact', head: true }));
  return n || 0;
}

// =====================================================================
// SEND JOB
// =====================================================================

export async function runSendJob() {
  const runId = await startRun('send');
  const summary: Record<string, unknown> = { sent: 0, drafted: 0, skipped_window: 0, failed: 0 };
  try {
    const s = await getSettings();
    if (!s.agent_enabled) return finishRun(runId, 'skipped', { reason: 'Agent is paused (kill switch)' });
    if (!(await gmail.isConnected())) return finishRun(runId, 'skipped', { reason: 'Mailbox not connected' });

    // --- Safety: auto-pause on high bounce / unsubscribe rates (last 7 days) ---
    const since7 = new Date(Date.now() - 7 * DAY).toISOString();
    const sent7 = await count('emails', (q) => q.eq('direction', 'outbound').eq('status', 'sent').gte('sent_at', since7));
    if (sent7 >= 20) {
      const bounces = await count('suppression', (q) => q.eq('reason', 'bounce').gte('created_at', since7));
      const unsubs = await count('suppression', (q) => q.eq('reason', 'unsubscribe').gte('created_at', since7));
      if (bounces / sent7 > Number(s.auto_pause_bounce_rate)) {
        await pauseAgent('system', `Bounce rate ${(100 * bounces / sent7).toFixed(1)}% over the last 7 days. Clean the list, then resume.`);
        return finishRun(runId, 'skipped', { reason: 'auto-paused: bounce rate' });
      }
      if (unsubs / sent7 > Number(s.auto_pause_unsub_rate)) {
        await pauseAgent('system', `Unsubscribe rate ${(100 * unsubs / sent7).toFixed(1)}% over the last 7 days. Review messaging, then resume.`);
        return finishRun(runId, 'skipped', { reason: 'auto-paused: unsubscribe rate' });
      }
    }

    // --- Daily cap (rolling 24h, sequence emails only; approved replies are not capped) ---
    const since24 = new Date(Date.now() - DAY).toISOString();
    const sent24 = await count('emails', (q) => q.eq('kind', 'sequence').eq('status', 'sent').gte('sent_at', since24));
    let slots = Math.min(PER_RUN, s.daily_cap - sent24);
    summary.sent_last_24h = sent24;
    if (slots <= 0) return finishRun(runId, 'skipped', { ...summary, reason: `Daily cap of ${s.daily_cap} reached` });

    // --- 1. Send emails already approved ---
    const { data: approved } = await db()
      .from('emails')
      .select('*, prospect:prospects(*)')
      .eq('kind', 'sequence')
      .eq('status', 'approved')
      .order('created_at')
      .limit(20);
    for (const row of approved || []) {
      if (slots <= 0) break;
      const p = row.prospect as Prospect;
      if (!['new', 'contacted'].includes(p.status) || (await isSuppressed(p.email))) {
        await db().from('emails').update({ status: 'rejected', error: `Cancelled: prospect is ${p.status}` }).eq('id', row.id);
        continue;
      }
      if (!inSendWindow(s, p.timezone)) {
        (summary.skipped_window as number)++;
        continue;
      }
      const ok = await sendSequenceEmail(row as EmailRow, p, s);
      ok ? (summary.sent as number)++ : (summary.failed as number)++;
      slots--;
    }

    // --- 2. Close out finished sequences ---
    await db()
      .from('prospects')
      .update({ status: 'no_reply', next_send_at: null })
      .eq('status', 'contacted')
      .gte('sequence_step', 3)
      .lte('next_send_at', new Date().toISOString());

    // --- 3. Write the next emails for due prospects ---
    let pending = await count('emails', (q) => q.eq('kind', 'sequence').eq('status', 'pending_approval'));
    const { data: due } = await db()
      .from('prospects')
      .select('*')
      .or(`and(status.eq.new,sequence_step.eq.0),and(status.eq.contacted,sequence_step.lt.3,next_send_at.lte.${new Date().toISOString()})`)
      .order('sequence_step', { ascending: false })
      .order('created_at')
      .limit(30);

    const dueIds = (due || []).map((p) => p.id);
    const { data: queued } = dueIds.length
      ? await db().from('emails').select('prospect_id').eq('kind', 'sequence').in('status', ['pending_approval', 'approved']).in('prospect_id', dueIds)
      : { data: [] as { prospect_id: string }[] };
    const alreadyQueued = new Set((queued || []).map((q) => q.prospect_id));

    for (const p of (due || []) as Prospect[]) {
      if (alreadyQueued.has(p.id)) continue;
      if (s.approve_first_emails ? pending >= MAX_PENDING_DRAFTS : slots <= 0) break;
      if (await isSuppressed(p.email)) {
        await db().from('prospects').update({ status: 'unsubscribed', next_send_at: null }).eq('id', p.id);
        continue;
      }
      if (!s.approve_first_emails && !inSendWindow(s, p.timezone)) {
        (summary.skipped_window as number)++;
        continue;
      }
      const step = p.sequence_step + 1;
      let firstSubject: string | null = null;
      if (step > 1) {
        const { data: first } = await db()
          .from('emails')
          .select('subject')
          .eq('prospect_id', p.id)
          .eq('kind', 'sequence')
          .eq('step', 1)
          .eq('status', 'sent')
          .maybeSingle();
        firstSubject = first?.subject?.replace(/^\s*<ADV>\s*/i, '') || null;
      }
      let draft;
      try {
        draft = await writeOutreach(p, s, step, firstSubject);
      } catch (e: any) {
        (summary.failed as number)++;
        summary.last_error = `${p.email}: ${String(e?.message || e).slice(0, 200)}`;
        continue; // try this prospect again next run
      }
      const row = {
        prospect_id: p.id,
        direction: 'outbound',
        kind: 'sequence',
        step,
        subject: complianceSubject(p, s, firstSubject || draft.subject),
        body_text: draft.body.trim(),
        status: s.approve_first_emails ? 'pending_approval' : 'approved',
      };
      const { data: inserted } = await db().from('emails').insert(row).select('*').single();
      (summary.drafted as number)++;
      if (s.approve_first_emails) {
        pending++;
      } else {
        const ok = await sendSequenceEmail(inserted as EmailRow, p, s);
        ok ? (summary.sent as number)++ : (summary.failed as number)++;
        slots--;
      }
    }
    if (s.approve_first_emails && (summary.drafted as number) > 0) {
      await notify(`📝 ${summary.drafted} new outreach email(s) are waiting for approval: ${env.appUrl()}/approvals`);
    }
    await finishRun(runId, 'ok', summary);
  } catch (e: any) {
    await finishRun(runId, 'error', summary, String(e?.message || e));
    await notify(`⚠️ Zydoo send job error: ${String(e?.message || e).slice(0, 300)}`);
  }
}

async function sendSequenceEmail(row: EmailRow, p: Prospect, s: Settings): Promise<boolean> {
  try {
    const { data: prev } = await db()
      .from('emails')
      .select('rfc_message_id')
      .eq('prospect_id', p.id)
      .eq('direction', 'outbound')
      .eq('status', 'sent')
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const res = await gmail.send({
      to: p.email,
      fromName: fromName(s),
      subject: row.subject || '',
      text: composeText(p, s, row.body_text || '', `step${row.step || 1}`),
      html: composeHtml(p, s, row.body_text || '', `step${row.step || 1}`),
      unsubscribeUrl: unsubscribeApiUrl(p.id),
      inReplyTo: prev?.rfc_message_id,
      threadId: p.gmail_thread_id,
    });
    const now = new Date();
    await db()
      .from('emails')
      .update({ status: 'sent', sent_at: now.toISOString(), gmail_message_id: res.id, gmail_thread_id: res.threadId, rfc_message_id: res.rfcMessageId })
      .eq('id', row.id);
    const step = row.step || 1;
    const [d1, d2] = s.followup_days.length >= 2 ? s.followup_days : [4, 10];
    const gapDays = step === 1 ? d1 : step === 2 ? Math.max(1, d2 - d1) : 4; // after step 3, wait 4 days then mark "no reply"
    await db()
      .from('prospects')
      .update({
        status: 'contacted',
        sequence_step: step,
        last_contacted_at: now.toISOString(),
        gmail_thread_id: res.threadId,
        next_send_at: new Date(now.getTime() + gapDays * DAY).toISOString(),
      })
      .eq('id', p.id);
    await audit('agent', 'email_sent', 'email', row.id, { to: p.email, step });
    return true;
  } catch (e: any) {
    await db().from('emails').update({ status: 'failed', error: String(e?.message || e).slice(0, 1000) }).eq('id', row.id);
    return false;
  }
}

// =====================================================================
// REPLY JOB
// =====================================================================

const STATUS_FOR: Record<string, Prospect['status']> = {
  interested: 'interested',
  question: 'question',
  not_interested: 'not_interested',
  unsubscribe: 'unsubscribed',
  other: 'replied',
};

export async function runReplyJob() {
  const runId = await startRun('replies');
  const summary = { checked: 0, matched: 0, drafts: 0, bounces: 0, unsubscribes: 0 };
  try {
    if (!(await gmail.isConnected())) return finishRun(runId, 'skipped', { reason: 'Mailbox not connected' });
    const s = await getSettings();
    const ids = await gmail.listInbox('in:inbox -from:me newer_than:3d', 50);
    summary.checked = ids.length;
    if (!ids.length) {
      await db().from('gmail_connection').update({ last_checked_at: new Date().toISOString() }).eq('id', 1);
      return finishRun(runId, 'ok', summary);
    }
    const { data: seen } = await db().from('emails').select('gmail_message_id').in('gmail_message_id', ids);
    const seenSet = new Set((seen || []).map((r) => r.gmail_message_id));

    for (const id of ids.filter((x) => !seenSet.has(x))) {
      const meta = await gmail.getMessage(id, 'metadata');
      const from = gmail.emailFrom(gmail.header(meta.payload, 'From'));

      // --- Bounces ---
      if (/^(mailer-daemon|postmaster)@/.test(from)) {
        const full = await gmail.getMessage(id);
        const text = gmail.bodyText(full.payload).toLowerCase();
        const { data: candidates } = await db().from('prospects').select('id, email').eq('status', 'contacted').eq('gmail_thread_id', full.threadId);
        let hit = candidates?.[0];
        if (!hit) {
          const found = Array.from(new Set(text.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [])).filter((e) => !/mailer-daemon|postmaster|google|zydoo/.test(e));
          if (found.length) {
            const { data } = await db().from('prospects').select('id, email').in('email', found).limit(1);
            hit = data?.[0];
          }
        }
        if (hit) {
          await db().from('prospects').update({ status: 'bounced', next_send_at: null }).eq('id', hit.id);
          await suppress(hit.email, 'bounce');
          await db().from('emails').insert({
            prospect_id: hit.id, direction: 'inbound', kind: 'inbound', status: 'received', classification: 'bounce',
            subject: gmail.header(meta.payload, 'Subject'), body_text: '(bounce notice)', gmail_message_id: id,
            gmail_thread_id: full.threadId, received_at: new Date().toISOString(),
          });
          await gmail.labelMessage(id, 'Zydoo/Bounced');
          summary.bounces++;
        }
        continue;
      }

      // --- Match to a prospect ---
      let { data: p } = await db().from('prospects').select('*').eq('email', from).maybeSingle();
      if (!p && meta.threadId) {
        ({ data: p } = await db().from('prospects').select('*').eq('gmail_thread_id', meta.threadId).maybeSingle());
      }
      if (!p) continue; // not part of the campaign
      summary.matched++;
      const prospect = p as Prospect;

      const full = await gmail.getMessage(id);
      const subject = gmail.header(full.payload, 'Subject') || '';
      const replyText = gmail.stripQuoted(gmail.bodyText(full.payload));
      const { data: inbound, error: insErr } = await db()
        .from('emails')
        .insert({
          prospect_id: prospect.id, direction: 'inbound', kind: 'inbound', status: 'received', subject, body_text: replyText,
          gmail_message_id: id, gmail_thread_id: full.threadId, rfc_message_id: gmail.header(full.payload, 'Message-ID'),
          received_at: new Date(Number(full.internalDate) || Date.now()).toISOString(),
        })
        .select('*')
        .single();
      if (insErr) continue; // already processed by a parallel run

      const { data: history } = await db()
        .from('emails')
        .select('direction, subject, body_text, created_at')
        .eq('prospect_id', prospect.id)
        .neq('id', inbound.id)
        .in('status', ['sent', 'received'])
        .order('created_at', { ascending: false })
        .limit(4);
      const thread = (history || [])
        .reverse()
        .map((e) => `[${e.direction === 'outbound' ? 'ZYDOO' : 'PROSPECT'}] ${e.subject}\n${(e.body_text || '').slice(0, 1500)}`)
        .join('\n\n');

      const a = await analyseReply(prospect, s, thread, replyText);
      await db().from('emails').update({ classification: a.classification, ai_summary: a.summary }).eq('id', inbound.id);

      // Any queued outreach for this person is cancelled once they reply.
      await db().from('emails').update({ status: 'rejected', error: 'Cancelled: prospect replied' }).eq('prospect_id', prospect.id).eq('kind', 'sequence').in('status', ['pending_approval', 'approved']);

      const now = new Date().toISOString();
      if (a.classification === 'out_of_office') {
        const later = new Date(Math.max(Date.now(), new Date(prospect.next_send_at || 0).getTime()) + 5 * DAY).toISOString();
        await db().from('prospects').update({ next_send_at: later, last_reply_at: now }).eq('id', prospect.id);
        await gmail.labelMessage(id, 'Zydoo/Out of office');
        continue;
      }
      const status =
        a.classification === 'unsubscribe' ? 'unsubscribed' : a.escalate ? 'escalated' : STATUS_FOR[a.classification] || 'replied';
      await db().from('prospects').update({ status, next_send_at: null, last_reply_at: now }).eq('id', prospect.id);

      if (a.classification === 'unsubscribe') {
        await suppress(prospect.email, 'unsubscribe');
        await gmail.labelMessage(id, 'Zydoo/Unsubscribed');
        await audit('agent', 'unsubscribed_by_reply', 'prospect', prospect.id);
        summary.unsubscribes++;
        continue;
      }

      if (a.draft_needed && a.draft_body.trim()) {
        const reSubject = `Re: ${subject.replace(/^(\s*(re|aw|fwd?):\s*)+/i, '').replace(/^\s*<ADV>\s*/i, '')}`;
        await db().from('emails').insert({
          prospect_id: prospect.id, direction: 'outbound', kind: 'reply', status: 'pending_approval', subject: reSubject,
          body_text: a.draft_body.trim(), in_reply_to: inbound.id, classification: a.classification,
          ai_summary: a.escalate ? `ESCALATE: ${a.escalation_reason}` : a.summary,
        });
        summary.drafts++;
      }
      await gmail.labelMessage(id, a.escalate ? 'Zydoo/Needs you' : a.draft_needed ? 'Zydoo/Needs approval' : `Zydoo/${status}`);
      const name = [prospect.first_name, prospect.last_name].filter(Boolean).join(' ') || prospect.email;
      await notify(
        `${a.escalate ? '🚩 Needs you' : '💬 New reply'}: ${name}${prospect.company ? ` (${prospect.company})` : ''} — ${a.classification}\n${a.summary}${
          a.escalate ? `\nWhy: ${a.escalation_reason}` : ''
        }\n${a.draft_needed ? `Draft ready: ${env.appUrl()}/approvals` : ''}`,
      );
    }
    await db().from('gmail_connection').update({ last_checked_at: new Date().toISOString() }).eq('id', 1);
    await finishRun(runId, 'ok', summary);
  } catch (e: any) {
    await finishRun(runId, 'error', summary, String(e?.message || e));
    await notify(`⚠️ Zydoo reply job error: ${String(e?.message || e).slice(0, 300)}`);
  }
}

// =====================================================================
// HUMAN-APPROVED REPLY
// =====================================================================

export async function sendApprovedReply(emailId: string, actor: string, subject: string, body: string) {
  const s = await getSettings();
  const { data: row } = await db().from('emails').select('*, prospect:prospects(*)').eq('id', emailId).single();
  if (!row || row.status !== 'pending_approval' || row.kind !== 'reply') throw new Error('This draft is no longer pending.');
  const p = row.prospect as Prospect;
  if (await isSuppressed(p.email)) throw new Error(`${p.email} has unsubscribed. Reply not sent.`);
  const { data: inbound } = row.in_reply_to
    ? await db().from('emails').select('gmail_thread_id, rfc_message_id').eq('id', row.in_reply_to).single()
    : { data: null };
  const res = await gmail.send({
    to: p.email,
    fromName: fromName(s),
    subject,
    text: composeText(p, s, body, 'reply'),
    html: composeHtml(p, s, body, 'reply'),
    unsubscribeUrl: unsubscribeApiUrl(p.id),
    inReplyTo: inbound?.rfc_message_id,
    threadId: inbound?.gmail_thread_id || p.gmail_thread_id,
  });
  const now = new Date().toISOString();
  await db()
    .from('emails')
    .update({
      status: 'sent', subject, body_text: body, sent_at: now, approved_by: actor, approved_at: now,
      gmail_message_id: res.id, gmail_thread_id: res.threadId, rfc_message_id: res.rfcMessageId,
    })
    .eq('id', emailId);
  await db().from('prospects').update({ last_contacted_at: now }).eq('id', p.id);
  await audit(actor, 'reply_approved_and_sent', 'email', emailId, { to: p.email });
}
