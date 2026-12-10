import { NextResponse } from 'next/server';
import { authClient } from '@/lib/supabase';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (code) {
    const supa = await authClient();
    const { error } = await supa.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(`${env.appUrl()}/login?error=${encodeURIComponent(error.message)}`);
  }
  return NextResponse.redirect(`${env.appUrl()}/`);
}
