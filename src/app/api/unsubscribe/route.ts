import { NextResponse } from 'next/server';
import { verifyId } from '@/lib/crypto';
import { db } from '@/lib/supabase';
import { audit, suppress } from '@/lib/ops';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

/** Handles RFC 8058 one-click unsubscribe (POST from Gmail/Yahoo) and the button on /unsubscribe. */
export async function POST(req: Request) {
  const url = new URL(req.url);
  let p = url.searchParams.get('p') || '';
  let t = url.searchParams.get('t') || '';
  const ct = req.headers.get('content-type') || '';
  if (!p && ct.includes('form')) {
    const form = await req.formData();
    p = String(form.get('p') || '');
    t = String(form.get('t') || '');
  }
  if (!p || !verifyId(p, t)) return NextResponse.json({ error: 'invalid link' }, { status: 400 });

  const { data: prospect } = await db().from('prospects').select('id, email').eq('id', p).maybeSingle();
  if (prospect) {
    await suppress(prospect.email, 'unsubscribe');
    await db().from('prospects').update({ status: 'unsubscribed', next_send_at: null }).eq('id', p);
    await db().from('emails').update({ status: 'rejected', error: 'Cancelled: unsubscribed' }).eq('prospect_id', p).in('status', ['pending_approval', 'approved']);
    await audit('prospect', 'unsubscribed_by_link', 'prospect', p);
  }
  // Browser form submissions get a confirmation page; one-click POSTs from mail clients get 200.
  if (ct.includes('application/x-www-form-urlencoded') && !url.searchParams.get('p')) {
    return NextResponse.redirect(`${env.appUrl()}/unsubscribe?done=1`, 303);
  }
  return NextResponse.json({ ok: true });
}
