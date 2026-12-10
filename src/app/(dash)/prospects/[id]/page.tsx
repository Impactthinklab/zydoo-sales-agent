import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/supabase';
import { STATUSES } from '@/lib/types';
import { suppressProspect, updateProspect } from '../../../actions';
import { Notices, StatusPill, name, when } from '../../../ui';

export default async function ProspectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: p } = await db().from('prospects').select('*').eq('id', id).maybeSingle();
  if (!p) notFound();
  const { data: emails } = await db().from('emails').select('*').eq('prospect_id', id).order('created_at');
  const { data: sup } = await db().from('suppression').select('reason, created_at').eq('email', p.email).maybeSingle();

  return (
    <>
      <div className="head">
        <div>
          <p className="small">
            <Link href="/prospects">← Prospects</Link>
          </p>
          <h1>
            {name(p)} <StatusPill status={p.status} />
          </h1>
          <p className="muted">
            {p.email}
            {p.company ? ` · ${p.company}` : ''}
            {p.title ? ` · ${p.title}` : ''}
            {p.country ? ` · ${p.country}` : ''}
          </p>
        </div>
      </div>
      <Notices sp={sp} />
      {sup && (
        <div className="notice err">
          On the do-not-contact list ({sup.reason}, {when(sup.created_at)}). Nothing will be sent to this address.
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <div>
          <h2>Conversation</h2>
          {!emails?.length && <div className="card muted">No emails yet. This contact is queued for the first outreach email.</div>}
          {(emails || []).map((e: any) => (
            <div key={e.id} className="card" style={{ marginBottom: 10, marginLeft: e.direction === 'inbound' ? 0 : 24, marginRight: e.direction === 'inbound' ? 24 : 0 }}>
              <div className="row small muted" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <span>
                  {e.direction === 'inbound' ? `From ${p.first_name || 'prospect'}` : e.kind === 'reply' ? 'Our reply' : `Outreach email ${e.step}`}
                  {e.classification ? ` · ${e.classification}` : ''}
                </span>
                <span>
                  <span className={`pill ${e.status === 'sent' || e.status === 'received' ? 'ok' : e.status === 'failed' ? 'error' : ''}`}>{e.status.replace('_', ' ')}</span>{' '}
                  {when(e.sent_at || e.received_at || e.created_at)}
                </span>
              </div>
              {e.ai_summary && <p className="small"><em>{e.ai_summary}</em></p>}
              <div className="mail">
                <strong>{e.subject}</strong>
                {'\n\n'}
                {e.body_text}
              </div>
              {e.error && <p className="small" style={{ color: 'var(--bad)', marginTop: 6 }}>{e.error}</p>}
            </div>
          ))}
        </div>

        <div>
          <div className="card" style={{ marginBottom: 14 }}>
            <h2>Update</h2>
            <form action={updateProspect}>
              <input type="hidden" name="id" value={p.id} />
              <div className="field">
                <label>Status</label>
                <select name="status" defaultValue={p.status}>
                  {STATUSES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Segment</label>
                <select name="segment" defaultValue={p.segment}>
                  <option value="individual">Individual</option>
                  <option value="company">Company (bulk offer)</option>
                </select>
              </div>
              <div className="field">
                <label>Revenue from this contact (S$)</label>
                <input type="number" name="revenue" min="0" step="0.01" defaultValue={Number(p.revenue) || ''} />
              </div>
              <div className="field">
                <label>Notes (Claude uses these to personalise)</label>
                <textarea name="notes" defaultValue={p.notes || ''} style={{ minHeight: 80 }} />
              </div>
              <button className="btn primary">Save</button>
            </form>
          </div>
          <div className="card small">
            <h2>Details</h2>
            <p>Source: {p.source || '—'}</p>
            <p>Consent: {p.consent === 'cold' ? 'Cold (<ADV> label)' : 'Opted in'}</p>
            <p>Time zone: {p.timezone || 'Default'}</p>
            <p>Emails sent: {p.sequence_step} / 3</p>
            <p>Next email: {p.next_send_at ? when(p.next_send_at) : p.status === 'new' ? 'Queued' : '—'}</p>
            {!sup && (
              <form action={suppressProspect} style={{ marginTop: 12 }}>
                <input type="hidden" name="id" value={p.id} />
                <button className="btn danger">Never contact again</button>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
