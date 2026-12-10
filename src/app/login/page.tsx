import { signInWithPassword } from '../actions';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return (
    <div className="center">
      <div className="card">
        <h1>Zydoo Sales Agent</h1>
        <p className="muted" style={{ marginBottom: 20 }}>Sign in with your email and password.</p>
        {sp.error === 'not_allowed' && <div className="notice err">This account doesn't have access to the dashboard.</div>}
        {sp.error && sp.error !== 'not_allowed' && <div className="notice err">{sp.error}</div>}
        <form action={signInWithPassword}>
          <div className="field">
            <label>Email</label>
            <input type="email" name="email" required autoFocus autoComplete="username" placeholder="sales@zydoo.ai" />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" name="password" required autoComplete="current-password" />
          </div>
          <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }}>
            Sign in
          </button>
        </form>
        <p className="muted small" style={{ marginTop: 16 }}>Forgot your password? Ask another admin to reset it from Settings.</p>
      </div>
    </div>
  );
}
