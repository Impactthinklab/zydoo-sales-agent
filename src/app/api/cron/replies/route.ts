import { NextResponse } from 'next/server';
import { checkCronAuth } from '@/lib/crypto';
import { runReplyJob } from '@/lib/agent';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function handle(req: Request) {
  if (!checkCronAuth(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await runReplyJob();
  return NextResponse.json({ ok: true });
}
export const GET = handle;
export const POST = handle;
