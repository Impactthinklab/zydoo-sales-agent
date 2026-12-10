import Link from 'next/link';
import { db } from '@/lib/supabase';
import { name, when } from '../../ui';

export default async function Activity({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const tab = sp.tab || 'emails';
  return (
    <>
      <div className="head">
        <div>
          <h1>Activity</h1>
          <p className="muted">Every email, agent run and human action is recorded here.</p>
        </div>
      </div>
      <div className="tabs">
        <Link className={tab === 'emails' ? 'on' : ''} href="/activity">Emails</Link>
        <Link className={tab === 'runs' ? 'on' : ''} href="/activity?tab=runs">Agent runs</Link>
        <Link className={tab === 'audit' ? 'on' : ''} href="/activity?tab=audit">Audit log</Link>
      </div>
      {tab === 'emails' && <Emails />}
      {tab === 'runs' && <Runs />}
      {tab === 'audit' && <Audit />}
    </>
  );
}

async function Emails() {
  const { data } = await db()
    .from('emails')
    .select('id, direction, kind, step, status, classification, subject, sent_at, received_at, created_at, error, prospect:prospects(id, email, first_name, last_name)')
    .in('status', ['sent', 'received', 'failed'])
    .order('created_at', { ascending: false })
    .limit(200);
  return (
    <div className="card tablewrap" style={{ padding: 0 }}>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Prospect</th>
            <th>Type</th>
            <th>Subject</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {(data || []).map((e: any) => (
            <tr key={e.id}>
              <td className="small">{when(e.sent_at || e.received_at || e.created_at)}</td>
              <td>
                <Link href={`/prospects/${e.prospect.id}`}>{name(e.prospect)}</Link>
              </td>
              <td className="small">{e.direction === 'inbound' ? `⬅ Reply${e.classification ? ` · ${e.classification}` : ''}` : e.kind === 'reply' ? '➡ Our reply' : `➡ Outreach ${e.step}`}</td>
              <td>{e.subject}</td>
              <td>
                <span className={`pill ${e.status === 'failed' ? 'error' : 'ok'}`}>{e.status}</span>
                {e.error && <div className="small" style={{ color: 'var(--bad)' }}>{e.error.slice(0, 140)}</div>}
              </td>
            </tr>
          ))}
          {!data?.length && (
            <tr>
              <td colSpan={5} className="muted">No emails yet.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

async function Runs() {
  const { data } = await db().from('agent_runs').select('*').order('started_at', { ascending: false }).limit(150);
  return (
    <div className="card tablewrap" style={{ padding: 0 }}>
      <table>
        <thead>
          <tr>
            <th>Started</th>
            <th>Agent</th>
            <th>Status</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {(data || []).map((r: any) => (
            <tr key={r.id}>
              <td className="small">{when(r.started_at)}</td>
              <td>{r.job === 'send' ? 'Outreach writer & sender' : 'Reply reader'}</td>
              <td>
                <span className={`pill ${r.status}`}>{r.status}</span>
              </td>
              <td className="small muted">{r.error || (r.summary ? JSON.stringify(r.summary).replace(/[{}"]/g, '').replace(/,/g, ' · ') : '')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Audit() {
  const { data } = await db().from('audit_log').select('*').order('created_at', { ascending: false }).limit(200);
  return (
    <div className="card tablewrap" style={{ padding: 0 }}>
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>Action</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {(data || []).map((a: any) => (
            <tr key={a.id}>
              <td className="small">{when(a.created_at)}</td>
              <td className="small">{a.actor}</td>
              <td>{a.action.replace(/_/g, ' ')}</td>
              <td className="small muted">{a.details ? JSON.stringify(a.details).slice(0, 160) : a.entity_id || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
