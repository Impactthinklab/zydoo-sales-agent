import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { authUrl } from '@/lib/gmail';
import { signId } from '@/lib/crypto';

export const dynamic = 'force-dynamic';

export async function GET() {
  await requireAdmin();
  const ts = Date.now().toString();
  return NextResponse.redirect(authUrl(`${ts}.${signId(ts, 'oauth')}`));
}
