import { verifyId } from '@/lib/crypto';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Unsubscribe · Zydoo' };

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const valid = sp.p && sp.t && verifyId(sp.p, sp.t);
  return (
    <div className="center">
      <div className="card" style={{ textAlign: 'center' }}>
        <h1>Zydoo</h1>
        {sp.done ? (
          <p style={{ marginTop: 12 }}>You're unsubscribed. You won't receive any more emails from us. Sorry for the interruption.</p>
        ) : valid ? (
          <>
            <p className="muted" style={{ margin: '12px 0 20px' }}>Stop all emails from Zydoo to this address?</p>
            <form action="/api/unsubscribe" method="post">
              <input type="hidden" name="p" value={sp.p} />
              <input type="hidden" name="t" value={sp.t} />
              <button className="btn primary big" type="submit">
                Unsubscribe
              </button>
            </form>
          </>
        ) : (
          <p style={{ marginTop: 12 }}>
            This link isn't valid. Reply to any of our emails with "unsubscribe" and we'll remove you right away.
          </p>
        )}
      </div>
    </div>
  );
}
