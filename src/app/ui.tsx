import { STATUSES, type ProspectStatus } from '@/lib/types';

export function StatusPill({ status }: { status: ProspectStatus | string }) {
  const label = STATUSES.find((s) => s.key === status)?.label || status.replace(/_/g, ' ');
  return <span className={`pill ${status}`}>{label}</span>;
}

export function Notices({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const msg = typeof sp.msg === 'string' ? sp.msg : null;
  const err = typeof sp.err === 'string' ? sp.err : null;
  return (
    <>
      {msg && <div className="notice">{msg}</div>}
      {err && <div className="notice err">{err}</div>}
    </>
  );
}

export function when(d: string | null | undefined) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function name(p: { first_name: string | null; last_name: string | null; email: string }) {
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email;
}

export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
