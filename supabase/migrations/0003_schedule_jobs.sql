-- Runs the two agents every 15 minutes by calling the Vercel app.
-- Before running: replace APP_URL and CRON_SECRET (same value as in Vercel env vars).
-- Works on any Vercel plan (Vercel Hobby crons only run once a day).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('REPLACE_WITH_CRON_SECRET', 'zydoo_cron_secret');
select vault.create_secret('https://REPLACE_WITH_APP_URL', 'zydoo_app_url');

create or replace function private.call_agent(job text) returns void
language plpgsql security definer set search_path = public as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'zydoo_app_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'zydoo_cron_secret');
begin
  perform net.http_post(
    url := base || '/api/cron/' || job,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 300000
  );
end $$;
revoke all on function private.call_agent(text) from public, anon, authenticated;

select cron.schedule('zydoo-send', '*/15 * * * *', $$select private.call_agent('send')$$);
select cron.schedule('zydoo-replies', '7-59/15 * * * *', $$select private.call_agent('replies')$$);
