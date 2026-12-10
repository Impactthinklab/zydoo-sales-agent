import { NextResponse } from 'next/server';
import { authClient } from '@/lib/supabase';
import { env } from '@/lib/env';

export async function POST() {
  const supa = await authClient();
  await supa.auth.signOut();
  return NextResponse.redirect(`${env.appUrl()}/login`, 303);
}
