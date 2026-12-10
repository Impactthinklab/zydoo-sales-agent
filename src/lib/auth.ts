import { redirect } from 'next/navigation';
import { authClient, db } from './supabase';

/** Returns the signed-in admin's email, or redirects to /login. */
export async function requireAdmin(): Promise<string> {
  const supa = await authClient();
  const { data } = await supa.auth.getUser();
  const email = data.user?.email?.toLowerCase();
  if (!email) redirect('/login');
  const { data: row } = await db().from('admin_users').select('email').eq('email', email).maybeSingle();
  if (!row) redirect('/login?error=not_allowed');
  return email;
}
