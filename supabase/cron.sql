-- Run after creating all named secrets in Supabase Vault.
-- URL placeholder format: https://YOUR_PROJECT_REF.supabase.co/functions/v1/poll
-- API key placeholder: your project's public anon/publishable API key.
-- Secret placeholder: the same value configured as the CRON_SECRET Edge Function secret.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

revoke all on table net.http_request_queue from public, anon, authenticated;

do $validation$
begin
  if not exists (
    select 1
    from vault.decrypted_secrets
    where name = 'reddit_lead_tracker_poll_url'
      and decrypted_secret <> ''
  ) then
    raise exception 'Vault secret reddit_lead_tracker_poll_url is required.';
  end if;
  if not exists (
    select 1
    from vault.decrypted_secrets
    where name = 'reddit_lead_tracker_poll_apikey'
      and decrypted_secret <> ''
  ) then
    raise exception 'Vault secret reddit_lead_tracker_poll_apikey is required.';
  end if;
  if not exists (
    select 1
    from vault.decrypted_secrets
    where name = 'reddit_lead_tracker_cron_secret'
      and decrypted_secret <> ''
  ) then
    raise exception 'Vault secret reddit_lead_tracker_cron_secret is required.';
  end if;
end;
$validation$;

select cron.unschedule(jobid)
from cron.job
where jobname in ('reddit-lead-tracker-poll', 'reddit-lead-tracker-cleanup');

select cron.schedule(
  'reddit-lead-tracker-poll',
  '*/15 * * * *',
  $poll$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'reddit_lead_tracker_poll_url'
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'reddit_lead_tracker_poll_apikey'
        ),
        'x-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'reddit_lead_tracker_cron_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
  $poll$
);

select cron.schedule(
  'reddit-lead-tracker-cleanup',
  '15 2 * * *',
  $cleanup$
    delete from public.leads
    where found_at < pg_catalog.now() - interval '90 days';
  $cleanup$
);
