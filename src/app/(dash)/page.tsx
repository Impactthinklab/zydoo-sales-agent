import Link from 'next/link';
import { db } from '@/lib/supabase';
import { getSettings } from '@/lib/ops';
import { isConnected } from '@/lib/gmail';
import { setAgentEnabled } from '../actions';
import { STATUSES } from '@/lib/types';
import { StatusPill, money, when } from '../ui';

const GOAL = 10_000;
const DAY = 86_400_000;

async function c(table: string, f: (q: any) => any) {
  const { count } = await f(db().from(table).select('*', { count: 'exact', head: true }));
  return count || 0;
}

export default async function Overview() {
  const s = await getSettings();
  const gmail = await isConnected();
  const since24 = new Date(Date.now() - DAY).toISOString();
  const since7 = new Date(Date.now() - 7 * DAY).toISOString();

  const [{ data: stats }, sent24, sentAll, sent7, bounces7, unsubs7, replied, pending, { data: runs }] = await Promise.all([
    db().from('pipeline_stats').select('*'),
    c('emails', (q) => q.eq('kind', 'sequence').eq('status', 'sent').gte('sent_at', since24)),
    c('emails', (q) => q.eq('direction', 'outbound').eq('status', 'sent')),
    c('emails', (q) => q.eq('direction', 'outbound').eq('status', 'sent').gte('sent_at', since7)),
    c('suppression', (q) => q.eq('reason', 'bounce').gte('created_at', since7)),
    c('suppression', (q) => q.eq('reason', 'unsubscribe').gte('created_at', since7)),
    c('prospects', (q) => q.not('last_reply_at', 'is', null)),
    c('emails', (q) => q.eq('status', 'pending_approval')),
    db().from('agent_runs').select('*').order('started_at', { ascending: false }).limit(12),
  ]);

  const by = Object.fromEntries((stats || []).map((r: any) => [r.status, r]));
  const n = (k: string) => by[k]?.n || 0;
  const total = (stats || []).reduce((a: number, r: any) => a + r.n, 0);
  const revenue = (stats || []).reduce((a: number, r: any) => a + Number(r.revenue), 0);
  const reached = total - n('new');
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—');
  const lastRun = (job: string) => (runs || []).find((r: any) => r.job === job);
  const on = s.agent_enabled;

  return (
    <>
      <div className="head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Outreach from {gmail?.email || 'sales@zydoo.ai'} · goal {money(GOAL)} / month</p>
        </div>
        <a className="btn" href="/api/export">Download Excel</a>
      </div>

      {!gmail && (
        <div className="notice warn">
          Mailbox not connected. <Link href="/settings">Connect sales@zydoo.ai</Link> before turning the agent on.
        </div>
      )}
      {s.physical_address.includes('[ADD') && (
        <div className="notice warn">
          Add your business address in <Link href="/settings">Settings</Link>. It's required in the footer of every outreach email.
        </div>
      )}

      <div className={`card kill ${on ? '' : 'off'}`} style={{ marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>
            <span className={`dot ${on ? '' : 'off'}`} />
            Agent is {on ? 'running' : 'paused'}
          </h2>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {on
              ? `Sending up to ${s.daily_cap}/day, ${s.window_start_hour}:00–${s.window_end_hour}:00 recipient time, weekdays. ${s.approve_first_emails ? 'Outreach emails need your approval.' : 'Outreach sends automatically.'} Replies always need approval.`
              : s.paused_reason || 'Nothing will be sent until you resume.'}
          </p>
        </div>
        <form action={setAgentEnabled}>
          <input type="hidden" name="enable" value={on ? 'false' : 'true'} />
          <button className={`btn big ${on ? 'danger' : 'good'}`} type="submit" disabled={!on && !gmail}>
            {on ? '■ Stop all sending' : '▶ Start agent'}
          </button>
        </form>
      </div>

      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card stat">
          <div className="label">Prospects</div>
          <div className="value">{total}</div>
          <div className="sub">{n('new')} not yet contacted</div>
        </div>
        <div className="card stat">
          <div className="label">Emails sent</div>
          <div className="value">{sentAll}</div>
          <div className="sub">
            {sent24} / {s.daily_cap} in last 24h
          </div>
        </div>
        <div className="card stat">
          <div className="label">Reply rate</div>
          <div className="value">{pct(replied, reached)}</div>
          <div className="sub">{replied} people replied</div>
        </div>
        <div className="card stat">
          <div className="label">Waiting for you</div>
          <div className="value">{pending + n('escalated')}</div>
          <div className="sub">
            <Link href="/approvals">{pending} drafts</Link> · {n('escalated')} escalated
          </div>
        </div>
      </div>

      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card">
          <h2>Pipeline</h2>
          <table>
            <tbody>
              {STATUSES.filter((st) => n(st.key) > 0 || ['new', 'contacted', 'interested', 'purchased', 'no_reply', 'not_interested'].includes(st.key)).map((st) => (
                <tr key={st.key}>
                  <td style={{ width: 140 }}>
                    <Link href={`/prospects?status=${st.key}`}>
                      <StatusPill status={st.key} />
                    </Link>
                  </td>
                  <td>
                    <div className="bar">
                      <div style={{ width: `${total ? (100 * n(st.key)) / total : 0}%` }} />
                    </div>
                  </td>
                  <td style={{ width: 50, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{n(st.key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card stat">
            <div className="label">Revenue tracked</div>
            <div className="value">{money(revenue)}</div>
            <div className="bar" style={{ margin: '8px 0 4px' }}>
              <div style={{ width: `${Math.min(100, (100 * revenue) / GOAL)}%`, background: 'var(--good)' }} />
            </div>
            <div className="sub">
              {n('purchased')} purchases · {pct(revenue, GOAL)} of monthly goal
            </div>
          </div>
          <div className="card">
            <h2>Deliverability · last 7 days</h2>
            <table>
              <tbody>
                <tr>
                  <td>Bounce rate</td>
                  <td style={{ textAlign: 'right' }}>
                    {pct(bounces7, sent7)} <span className="muted small">(auto-pause at {(100 * s.auto_pause_bounce_rate).toFixed(0)}%)</span>
                  </td>
                </tr>
                <tr>
                  <td>Unsubscribe rate</td>
                  <td style={{ textAlign: 'right' }}>
                    {pct(unsubs7, sent7)} <span className="muted small">(auto-pause at {(100 * s.auto_pause_unsub_rate).toFixed(0)}%)</span>
                  </td>
                </tr>
                <tr>
                  <td>Spam complaints</td>
                  <td style={{ textAlign: 'right' }}>
                    <a href="https://postmaster.google.com" target="_blank" rel="noreferrer">
                      Google Postmaster Tools ↗
                    </a>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <h2>Agents</h2>
        <table>
          <thead>
            <tr>
              <th>Agent</th>
              <th>Status</th>
              <th>Last run</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['send', 'Outreach writer & sender', 'Writes and sends personalised emails and follow-ups'],
              ['replies', 'Reply reader', 'Reads replies, sorts them, drafts answers for approval'],
            ].map(([job, title, desc]) => {
              const r: any = lastRun(job);
              const stale = !r || Date.now() - new Date(r.started_at).getTime() > 40 * 60_000;
              return (
                <tr key={job}>
                  <td>
                    <strong>{title}</strong>
                    <div className="muted small">{desc}</div>
                  </td>
                  <td>
                    <span className={`dot ${!on && job === 'send' ? 'off' : stale ? 'warn' : ''}`} />
                    {!on && job === 'send' ? 'Paused' : stale ? 'Not running' : 'Active'}
                  </td>
                  <td>{when(r?.started_at)}</td>
                  <td className="small">
                    {r ? <span className={`pill ${r.status}`}>{r.status}</span> : null}{' '}
                    <span className="muted">{r?.error || (r?.summary ? JSON.stringify(r.summary).replace(/[{}"]/g, '').replace(/,/g, ' · ') : '')}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
