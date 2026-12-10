import Link from 'next/link';
import { db } from '@/lib/supabase';
import { STATUSES } from '@/lib/types';
import { importCsv } from '../../actions';
import { Notices, StatusPill, money, name, when } from '../../ui';

const PAGE = 100;

export default async function Prospects({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const status = sp.status || '';
  const q = (sp.q || '').trim();
  const page = Math.max(1, Number(sp.page) || 1);

  let query = db().from('prospects').select('*', { count: 'exact' }).order('updated_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  if (status) query = query.eq('status', status);
  if (q) {
    const safe = q.replace(/[%,()]/g, '');
    query = query.or(`email.ilike.%${safe}%,company.ilike.%${safe}%,first_name.ilike.%${safe}%,last_name.ilike.%${safe}%`);
  }
  const { data: rows, count } = await query;
  const { data: stats } = await db().from('pipeline_stats').select('*');
  const n = (k: string) => (stats || []).find((r: any) => r.status === k)?.n || 0;
  const total = (stats || []).reduce((a: number, r: any) => a + r.n, 0);
  const link = (extra: Record<string, string>) => `/prospects?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}), ...extra })}`;

  return (
    <>
      <div className="head">
        <div>
          <h1>Prospects</h1>
          <p className="muted">{total} contacts</p>
        </div>
        <a className="btn" href="/api/export">Download Excel</a>
      </div>
      <Notices sp={sp} />

      <details className="card" style={{ marginBottom: 14 }} open={total === 0}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Import contacts (CSV)</summary>
        <form action={importCsv} style={{ marginTop: 14 }}>
          <p className="muted small">
            Columns recognised: <code>email</code> (required), <code>first_name</code>, <code>last_name</code> or <code>name</code>, <code>company</code>,{' '}
            <code>title</code>, <code>country</code>, <code>timezone</code> (e.g. Asia/Jakarta), <code>segment</code> (individual/company), <code>notes</code>. Duplicates and
            unsubscribed addresses are skipped automatically.
          </p>
          <div className="grid g3">
            <div className="field">
              <label>CSV file</label>
              <input type="file" name="file" accept=".csv,text/csv" required />
            </div>
            <div className="field">
              <label>Source (where these contacts came from)</label>
              <input type="text" name="source" placeholder="e.g. AI Summit Dec 2026 attendees" required />
            </div>
            <div className="field">
              <label>Consent</label>
              <select name="consent" defaultValue="cold">
                <option value="cold">Cold — no prior consent (adds &lt;ADV&gt; label)</option>
                <option value="opted_in">Opted in to hear from Zydoo</option>
              </select>
            </div>
          </div>
          <button className="btn primary">Import</button>
        </form>
      </details>

      <div className="tabs">
        <Link className={!status ? 'on' : ''} href={`/prospects${q ? `?q=${encodeURIComponent(q)}` : ''}`}>
          All {total}
        </Link>
        {STATUSES.filter((s) => n(s.key) > 0).map((s) => (
          <Link key={s.key} className={status === s.key ? 'on' : ''} href={`/prospects?status=${s.key}${q ? `&q=${encodeURIComponent(q)}` : ''}`}>
            {s.label} {n(s.key)}
          </Link>
        ))}
      </div>

      <form className="row" style={{ marginBottom: 14 }}>
        {status && <input type="hidden" name="status" value={status} />}
        <input type="text" name="q" defaultValue={q} placeholder="Search name, email or company" style={{ maxWidth: 360 }} />
        <button className="btn">Search</button>
      </form>

      <div className="card tablewrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Company</th>
              <th>Status</th>
              <th>Emails sent</th>
              <th>Last contacted</th>
              <th>Next email</th>
              <th>Last reply</th>
              <th>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((p: any) => (
              <tr key={p.id}>
                <td>
                  <Link href={`/prospects/${p.id}`}>{name(p)}</Link>
                  <div className="muted small">{p.email}</div>
                </td>
                <td>
                  {p.company || '—'}
                  <div className="muted small">{p.title || ''}</div>
                </td>
                <td>
                  <StatusPill status={p.status} />
                </td>
                <td>{p.sequence_step} / 3</td>
                <td>{when(p.last_contacted_at)}</td>
                <td>{p.status === 'new' ? 'Queued' : when(p.next_send_at)}</td>
                <td>{when(p.last_reply_at)}</td>
                <td>{Number(p.revenue) ? money(Number(p.revenue)) : '—'}</td>
              </tr>
            ))}
            {!rows?.length && (
              <tr>
                <td colSpan={8} className="muted">
                  No contacts here yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {(count || 0) > PAGE && (
        <div className="row" style={{ marginTop: 12 }}>
          {page > 1 && (
            <Link className="btn" href={link({ page: String(page - 1) })}>
              ← Previous
            </Link>
          )}
          <span className="muted">
            Page {page} of {Math.ceil((count || 0) / PAGE)}
          </span>
          {page * PAGE < (count || 0) && (
            <Link className="btn" href={link({ page: String(page + 1) })}>
              Next →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
