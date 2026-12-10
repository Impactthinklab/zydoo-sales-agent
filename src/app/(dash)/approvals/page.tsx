import Link from 'next/link';
import { db } from '@/lib/supabase';
import { approveAllOutreach, approveEmail, rejectEmail } from '../../actions';
import { Notices, StatusPill, name, when } from '../../ui';

export default async function Approvals({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const { data: raw, error } = await db()
    .from('emails')
    .select('*, prospect:prospects!emails_prospect_id_fkey(*)')
    .eq('status', 'pending_approval')
    .order('created_at');
  if (error) throw new Error(`Could not load approvals: ${error.message}`);

  // Load the prospect's message each reply draft answers (separate query: self-joins are fragile in PostgREST).
  const inboundIds = (raw || []).map((r: any) => r.in_reply_to).filter(Boolean);
  const { data: inbound } = inboundIds.length
    ? await db().from('emails').select('id, subject, body_text, received_at, classification').in('id', inboundIds)
    : { data: [] as any[] };
  const byId = new Map((inbound || []).map((m: any) => [m.id, m]));
  const rows = (raw || []).map((r: any) => ({ ...r, inbound: r.in_reply_to ? byId.get(r.in_reply_to) : null }));
  const replies = (rows || []).filter((r: any) => r.kind === 'reply');
  const outreach = (rows || []).filter((r: any) => r.kind === 'sequence');

  return (
    <>
      <div className="head">
        <div>
          <h1>Approvals</h1>
          <p className="muted">Nothing below is sent until you approve it. Edit freely before approving.</p>
        </div>
        {outreach.length > 1 && (
          <form action={approveAllOutreach}>
            <button className="btn">Approve all {outreach.length} outreach emails</button>
          </form>
        )}
      </div>
      <Notices sp={sp} />

      {!rows?.length && <div className="card muted">All clear. New drafts appear here when prospects reply or the agent writes outreach.</div>}

      {replies.length > 0 && <h2 style={{ marginTop: 8 }}>Replies to prospects ({replies.length})</h2>}
      {replies.map((r: any) => (
        <Item key={r.id} r={r} />
      ))}

      {outreach.length > 0 && <h2 style={{ marginTop: 24 }}>Outreach emails ({outreach.length})</h2>}
      {outreach.map((r: any) => (
        <Item key={r.id} r={r} />
      ))}
    </>
  );
}

function Item({ r }: { r: any }) {
  const p = r.prospect;
  const escalated = r.ai_summary?.startsWith('ESCALATE');
  return (
    <div className="card" style={{ marginBottom: 14, borderLeft: escalated ? '4px solid var(--bad)' : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <div>
          <Link href={`/prospects/${p.id}`}>
            <strong>{name(p)}</strong>
          </Link>{' '}
          <span className="muted">
            {p.email}
            {p.company ? ` · ${p.company}` : ''}
          </span>{' '}
          <StatusPill status={p.status} />
        </div>
        <span className="muted small">{r.kind === 'reply' ? 'Reply' : `Outreach · email ${r.step} of 3`}</span>
      </div>
      {r.ai_summary && <div className={`notice ${escalated ? 'err' : 'warn'}`}>{r.ai_summary}</div>}
      <div className={r.inbound ? 'approval' : ''}>
        {r.inbound && (
          <div>
            <label>
              They wrote · {when(r.inbound.received_at)} · {r.inbound.classification}
            </label>
            <div className="mail">
              <strong>{r.inbound.subject}</strong>
              {'\n\n'}
              {r.inbound.body_text}
            </div>
          </div>
        )}
        <form action={approveEmail}>
          <input type="hidden" name="id" value={r.id} />
          <div className="field">
            <label>Subject</label>
            <input type="text" name="subject" defaultValue={r.subject} required />
          </div>
          <div className="field">
            <label>Message (footer and unsubscribe link included)</label>
            <textarea name="body" defaultValue={r.body_text} required />
          </div>
          <div className="row">
            <button className="btn good" type="submit">
              {r.kind === 'reply' ? 'Approve & send now' : 'Approve'}
            </button>
            <button className="btn" formAction={rejectEmail} formNoValidate>
              Reject
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
