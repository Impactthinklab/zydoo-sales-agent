import { sendMagicLink } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return (
    <div className="center">
      <div className="card">
        <h1>Zydoo Sales Agent</h1>
        <p className="muted" style={{ marginBottom: 20 }}>Sign in with an approved email. We'll send you a one-time link.</p>
        {sp.sent && <div className="notice">If that email has access, a sign-in link is on its way. Check your inbox.</div>}
        {sp.error === 'not_allowed' && <div className="notice err">This account doesn't have access to the dashboard.</div>}
        {sp.error && sp.error !== 'not_allowed' && <div className="notice err">{sp.error}</div>}
        <form action={sendMagicLink}>
          <div className="field">
            <label>Email</label>
            <input type="email" name="email" required autoFocus placeholder="sales@zydoo.ai" />
          </div>
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }}>
            Email me a sign-in link
          </button>
        </form>
      </div>
    </div>
  );
}
