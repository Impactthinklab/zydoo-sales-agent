import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { exchangeCode } from '@/lib/gmail';
import { verifyId } from '@/lib/crypto';
import { audit } from '@/lib/ops';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const actor = await requireAdmin();
  const url = new URL(req.url);
  const [ts, sig] = (url.searchParams.get('state') || '').split('.');
  const back = (q: string) => NextResponse.redirect(`${env.appUrl()}/settings?${q}`);
  if (!ts || !verifyId(ts, sig, 'oauth') || Date.now() - Number(ts) > 15 * 60_000) return back('gmail_error=Invalid+or+expired+request');
  const code = url.searchParams.get('code');
  if (!code) return back(`gmail_error=${encodeURIComponent(url.searchParams.get('error') || 'No code returned')}`);
  try {
    const email = await exchangeCode(code);
    await audit(actor, 'mailbox_connected', 'gmail', email);
    return back('gmail=connected');
  } catch (e: any) {
    return back(`gmail_error=${encodeURIComponent(e.message)}`);
  }
}
