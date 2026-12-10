import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  const { data: meRow } = await db().from('admin_users').select('must_change_password').eq('email', me).maybeSingle();
  const { count: pending } = await db().from('emails').select('*', { count: 'exact', head: true }).eq('status', 'pending_approval');
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">
          Zydoo<span>Sales Agent</span>
        </div>
        <Link href="/">Overview</Link>
        <Link href="/approvals">
          Approvals {pending ? <span className="count">{pending}</span> : null}
        </Link>
        <Link href="/prospects">Prospects</Link>
        <Link href="/activity">Activity</Link>
        <Link href="/settings">Settings</Link>
        <div className="foot">
          <div>{me}</div>
          <form action="/auth/signout" method="post">
            <button type="submit">Sign out</button>
          </form>
        </div>
      </nav>
      <main className="main">
        {meRow?.must_change_password && (
          <div className="notice warn">
            You're signed in with a temporary password. <Link href="/settings#password">Set your own password</Link>.
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
