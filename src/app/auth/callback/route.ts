import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { authClient } from '@/lib/supabase';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * Handles both sign-in link styles:
 *  - ?token_hash=…&type=email  (works in any browser or device; recommended email template)
 *  - ?code=…                   (PKCE: only works in the same browser that requested the link)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const supa = await authClient();
  const fail = (msg: string) => NextResponse.redirect(`${env.appUrl()}/login?error=${encodeURIComponent(msg)}`);

  const tokenHash = url.searchParams.get('token_hash');
  const type = (url.searchParams.get('type') || 'email') as EmailOtpType;
  if (tokenHash) {
    const { error } = await supa.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) return fail(`${error.message}. Request a new link.`);
    return NextResponse.redirect(`${env.appUrl()}/`);
  }

  const code = url.searchParams.get('code');
  if (code) {
    const { error } = await supa.auth.exchangeCodeForSession(code);
    if (error) return fail('That link was opened in a different browser from the one that requested it. Request a new link and open it in this browser.');
    return NextResponse.redirect(`${env.appUrl()}/`);
  }

  const desc = url.searchParams.get('error_description');
  return fail(desc || 'Sign-in link is missing or expired. Request a new one.');
}
