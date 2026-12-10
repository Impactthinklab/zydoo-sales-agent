-- Moves citext out of public, moves the admin check into a private schema
-- (not callable via the REST API), and recreates the RLS policies against it.
create schema if not exists extensions;
alter extension citext set schema extensions;

create schema if not exists private;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.admin_users a where a.email = (auth.jwt() ->> 'email')::extensions.citext);
$$;
revoke all on function private.is_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;

drop policy admin_read on public.admin_users;
drop policy admin_all on public.settings;
drop policy admin_all on public.prospects;
drop policy admin_all on public.emails;
drop policy admin_all on public.suppression;
drop policy admin_read on public.agent_runs;
drop policy admin_read on public.audit_log;
drop function public.is_admin();

create policy admin_read on public.admin_users for select to authenticated using ((select private.is_admin()));
create policy admin_all on public.settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.prospects for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.emails for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.suppression for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_read on public.agent_runs for select to authenticated using ((select private.is_admin()));
create policy admin_read on public.audit_log for select to authenticated using ((select private.is_admin()));

comment on table public.gmail_connection is 'Encrypted Gmail OAuth token. Service role only; no RLS policies by design.';
