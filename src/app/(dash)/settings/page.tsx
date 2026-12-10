import { db } from '@/lib/supabase';
import { getSettings } from '@/lib/ops';
import { isConnected } from '@/lib/gmail';
import { addAdmin, changePassword, resetAdminPassword, saveSettings } from '../../actions';
import { requireAdmin } from '@/lib/auth';
import { Notices, when } from '../../ui';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const me = await requireAdmin();
  const s = await getSettings();
  const gmail = await isConnected();
  const { data: admins } = await db().from('admin_users').select('email, must_change_password').order('created_at');
  const mustChange = admins?.find((a) => a.email === me)?.must_change_password;

  return (
    <>
      <div className="head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Guardrails, sender details and what Claude knows about Zydoo.</p>
        </div>
      </div>
      <Notices sp={sp} />
      {sp.gmail === 'connected' && <div className="notice">Mailbox connected.</div>}
      {sp.gmail_error && <div className="notice err">Mailbox connection failed: {sp.gmail_error}</div>}

      <div className="card" style={{ marginBottom: 14 }}>
        <h2>Mailbox</h2>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <span className={`dot ${gmail ? '' : 'off'}`} />
            {gmail ? (
              <>
                Connected as <strong>{gmail.email}</strong> · inbox last checked {when(gmail.last_checked_at)}
              </>
            ) : (
              'Not connected'
            )}
          </div>
          <a className="btn primary" href="/api/gmail/connect">
            {gmail ? 'Reconnect' : 'Connect sales@zydoo.ai'}
          </a>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>
          Permissions: send email and read/label the inbox. Sign in as sales@zydoo.ai when Google asks.
        </p>
      </div>

      <form action={saveSettings}>
        <div className="grid g2">
          <div className="card">
            <h2>Guardrails</h2>
            <div className="grid g2">
              <div className="field">
                <label>Daily send cap</label>
                <input type="number" name="daily_cap" min={0} max={200} defaultValue={s.daily_cap} />
              </div>
              <div className="field">
                <label>Default time zone</label>
                <input type="text" name="default_timezone" defaultValue={s.default_timezone} />
              </div>
              <div className="field">
                <label>Send from (hour, recipient time)</label>
                <input type="number" name="window_start_hour" min={0} max={23} defaultValue={s.window_start_hour} />
              </div>
              <div className="field">
                <label>Send until (hour)</label>
                <input type="number" name="window_end_hour" min={1} max={24} defaultValue={s.window_end_hour} />
              </div>
            </div>
            <div className="field">
              <label>Sending days</label>
              <div className="checks">
                {DAYS.map((d, i) => (
                  <label key={d}>
                    <input type="checkbox" name="send_days" value={i + 1} defaultChecked={s.send_days.includes(i + 1)} /> {d}
                  </label>
                ))}
              </div>
            </div>
            <div className="field">
              <label>Follow-up days after first email (two numbers)</label>
              <input type="text" name="followup_days" defaultValue={s.followup_days.join(', ')} />
            </div>
            <div className="field checks">
              <label>
                <input type="checkbox" name="approve_first_emails" defaultChecked={s.approve_first_emails} /> Outreach emails need my approval before sending
              </label>
            </div>
            <p className="muted small">Replies to prospects always need approval.</p>
            <div className="field checks">
              <label>
                <input type="checkbox" name="adv_label" defaultChecked={s.adv_label} /> Add &lt;ADV&gt; to subject lines of cold emails
              </label>
            </div>
            <p className="muted small">
              Singapore's Spam Control Act requires &lt;ADV&gt; on unsolicited <em>bulk</em> email: more than 100 similar emails in 24 hours, 1,000 in 30 days or 10,000 in a year.
              With a daily cap of 33 or less you stay under those limits; above 33 the label is added automatically. Not legal advice.
            </p>
            <div className="grid g2">
              <div className="field">
                <label>Auto-pause if bounce rate exceeds (%)</label>
                <input type="number" name="auto_pause_bounce_rate" min={1} max={50} defaultValue={Math.round(s.auto_pause_bounce_rate * 100)} />
              </div>
              <div className="field">
                <label>Auto-pause if unsubscribe rate exceeds (%)</label>
                <input type="number" name="auto_pause_unsub_rate" min={1} max={50} defaultValue={Math.round(s.auto_pause_unsub_rate * 100)} />
              </div>
            </div>
          </div>

          <div className="card">
            <h2>Sender</h2>
            <div className="grid g2">
              <div className="field">
                <label>AI sales assistant name</label>
                <input type="text" name="persona_name" defaultValue={s.persona_name} />
              </div>
              <div className="field">
                <label>Title in signature</label>
                <input type="text" name="sender_title" defaultValue={s.sender_title} />
              </div>
            </div>
            <div className="field">
              <label>Business address (required in every outreach email)</label>
              <input type="text" name="physical_address" defaultValue={s.physical_address} />
            </div>
            <div className="grid g2">
              <div className="field">
                <label>Website</label>
                <input type="url" name="website_url" defaultValue={s.website_url} />
              </div>
            </div>
            <div className="field">
              <label>Booking link for calls (optional)</label>
              <input type="url" name="booking_url" defaultValue={s.booking_url || ''} placeholder="https://calendly.com/…" />
            </div>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <h2>What Claude knows</h2>
          <div className="field">
            <label>Product brief</label>
            <textarea name="product_brief" defaultValue={s.product_brief} />
          </div>
          <div className="field">
            <label>Brand and safety rules</label>
            <textarea name="brand_rules" defaultValue={s.brand_rules} />
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <button className="btn primary big">Save settings</button>
        </div>
      </form>

      <div className="card" style={{ marginTop: 24 }} id="password">
        <h2>Your password</h2>
        {mustChange && <div className="notice warn">You're using a temporary password. Set your own below.</div>}
        <form action={changePassword} className="grid g3" style={{ alignItems: 'end' }}>
          <div className="field">
            <label>New password (min 10 characters)</label>
            <input type="password" name="password" minLength={10} required autoComplete="new-password" />
          </div>
          <div className="field">
            <label>Confirm new password</label>
            <input type="password" name="confirm" minLength={10} required autoComplete="new-password" />
          </div>
          <div className="field">
            <button className="btn primary">Change password</button>
          </div>
        </form>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h2>Dashboard access</h2>
        <table style={{ marginBottom: 12 }}>
          <tbody>
            {(admins || []).map((a) => (
              <tr key={a.email}>
                <td>
                  {a.email}
                  {a.email === me ? <span className="muted small"> (you)</span> : null}
                </td>
                <td className="small muted">{a.must_change_password ? 'Temporary password' : 'Own password set'}</td>
                <td style={{ textAlign: 'right' }}>
                  <form action={resetAdminPassword} className="inline">
                    <input type="hidden" name="email" value={a.email} />
                    <button className="btn">Reset password</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={addAdmin} className="row">
          <input type="email" name="email" placeholder="name@gmail.com" required style={{ maxWidth: 320 }} />
          <button className="btn">Give access</button>
        </form>
        <p className="muted small" style={{ marginTop: 8 }}>A temporary password is shown once after you give access or reset. Share it privately.</p>
      </div>
    </>
  );
}
