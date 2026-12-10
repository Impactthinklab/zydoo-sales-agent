create extension if not exists citext;

-- Who may use the dashboard
create table public.admin_users (
  email citext primary key,
  created_at timestamptz not null default now()
);
insert into public.admin_users(email) values ('sales@zydoo.ai');

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users a where a.email = (auth.jwt() ->> 'email'));
$$;

-- Single-row agent settings (kill switch, caps, window, brand rules)
create table public.settings (
  id int primary key default 1 check (id = 1),
  agent_enabled boolean not null default false,
  daily_cap int not null default 25 check (daily_cap between 0 and 500),
  send_days int[] not null default '{1,2,3,4,5}',
  window_start_hour int not null default 9 check (window_start_hour between 0 and 23),
  window_end_hour int not null default 17 check (window_end_hour between 1 and 24),
  default_timezone text not null default 'Asia/Singapore',
  followup_days int[] not null default '{4,10}',
  approve_first_emails boolean not null default true,
  persona_name text not null default 'Zoe',
  sender_title text not null default 'Zydoo Team',
  physical_address text not null default 'Zydoo, [ADD BUSINESS ADDRESS], Singapore',
  discount_code text not null default 'Zydoo20',
  website_url text not null default 'https://zydoo.ai',
  booking_url text,
  brand_rules text not null default 'Warm, concise, practical. No hype, no false claims, no invented customers or statistics. Never offer discounts beyond Zydoo20 (20% off team, department and enterprise bulk orders). Never promise delivery dates. Escalate pricing negotiation, complaints, partnerships and enterprise deals to Rueben.',
  product_brief text not null default 'Zydoo AI design thinking cards: a physical card deck that helps individuals and teams run AI ideation and design thinking sessions. Sold individually and in bulk (team, department, enterprise tiers). Bulk orders get 20% off with code Zydoo20.',
  auto_pause_bounce_rate numeric not null default 0.05,
  auto_pause_unsub_rate numeric not null default 0.05,
  paused_reason text,
  updated_at timestamptz not null default now()
);
insert into public.settings(id) values (1);

create table public.prospects (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  first_name text,
  last_name text,
  company text,
  title text,
  country text,
  timezone text,
  segment text not null default 'individual' check (segment in ('individual','company')),
  source text,
  consent text not null default 'cold' check (consent in ('cold','opted_in')),
  status text not null default 'new' check (status in ('new','contacted','replied','question','interested','not_interested','purchased','unsubscribed','bounced','no_reply','escalated')),
  sequence_step int not null default 0,
  next_send_at timestamptz,
  last_contacted_at timestamptz,
  last_reply_at timestamptz,
  gmail_thread_id text,
  notes text,
  revenue numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.prospects(status);
create index on public.prospects(next_send_at);

create table public.emails (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  direction text not null check (direction in ('outbound','inbound')),
  kind text not null default 'sequence' check (kind in ('sequence','reply','inbound')),
  step int,
  subject text,
  body_text text,
  status text not null check (status in ('pending_approval','approved','sent','failed','rejected','received')),
  classification text,
  ai_summary text,
  in_reply_to uuid references public.emails(id),
  gmail_message_id text,
  gmail_thread_id text,
  rfc_message_id text,
  error text,
  approved_by text,
  approved_at timestamptz,
  sent_at timestamptz,
  received_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.emails(prospect_id);
create index on public.emails(status);
create unique index emails_gmail_message_id_key on public.emails(gmail_message_id) where gmail_message_id is not null;

create table public.suppression (
  email citext primary key,
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.agent_runs (
  id bigint generated always as identity primary key,
  job text not null,
  status text not null default 'running' check (status in ('running','ok','error','skipped')),
  summary jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.agent_runs(job, started_at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor text not null,
  action text not null,
  entity text,
  entity_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_log(created_at desc);

-- Gmail OAuth token: service role only (no RLS policies)
create table public.gmail_connection (
  id int primary key default 1 check (id = 1),
  email text not null,
  refresh_token_enc text not null,
  last_history_id text,
  last_checked_at timestamptz,
  updated_at timestamptz not null default now()
);

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;
create trigger prospects_touch before update on public.prospects for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

alter table public.admin_users enable row level security;
alter table public.settings enable row level security;
alter table public.prospects enable row level security;
alter table public.emails enable row level security;
alter table public.suppression enable row level security;
alter table public.agent_runs enable row level security;
alter table public.audit_log enable row level security;
alter table public.gmail_connection enable row level security;

create policy admin_read on public.admin_users for select to authenticated using (public.is_admin());
create policy admin_all on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.prospects for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.emails for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.suppression for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_read on public.agent_runs for select to authenticated using (public.is_admin());
create policy admin_read on public.audit_log for select to authenticated using (public.is_admin());

create or replace view public.pipeline_stats with (security_invoker = true) as
select status, count(*)::int as n, coalesce(sum(revenue),0) as revenue from public.prospects group by status;

create or replace view public.daily_sends with (security_invoker = true) as
select date_trunc('day', sent_at) as day, count(*)::int as n
from public.emails where direction = 'outbound' and status = 'sent'
group by 1 order by 1 desc;
