# Deployment

These commands use placeholders only. Replace each placeholder locally; never commit real key or secret values. Run them from the repository root.

## 1. Link the Supabase project and apply the schema

```powershell
supabase init
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db query --remote --file schema.sql
```

Run `supabase init` once if this checkout does not yet have `supabase/config.toml`; if it already exists, skip that command.
Confirm the database change when the CLI prompts. The schema enables RLS, seeds polling as enabled and alerts as disabled, exposes allowlisted read-only poll-run logs, and provides allowlisted polling-control RPCs.

## 2. Set Edge Function secrets

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase. Set only the application secrets:

```powershell
supabase secrets set REDDIT_CLIENT_ID="REPLACE_WITH_REDDIT_CLIENT_ID" REDDIT_CLIENT_SECRET="REPLACE_WITH_REDDIT_CLIENT_SECRET" ANTHROPIC_API_KEY="REPLACE_WITH_ANTHROPIC_API_KEY" CRON_SECRET="REPLACE_WITH_A_LONG_RANDOM_SECRET"
```

The value used for `CRON_SECRET` must also be stored in Vault below. Do not put these values in source files or logs.

## 3. Deploy the poll function

```powershell
supabase functions deploy poll --no-verify-jwt
```

The function disables the platform JWT check because cron uses a private `x-cron-secret` header instead. The function itself rejects requests unless that header matches `CRON_SECRET`.

## 4. Store the cron URL, API key, and header secret in Vault

In Supabase Dashboard, open **Database > Vault** and add these named secrets:

- `reddit_lead_tracker_poll_url`: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/poll`
- `reddit_lead_tracker_poll_apikey`: your project's public anon/publishable API key
- `reddit_lead_tracker_cron_secret`: the same value configured as `CRON_SECRET` in Step 2

Add these in the Vault UI rather than putting the cron secret in SQL text or a source file. If you need to rotate a Vault secret later, update its existing entry.

## 5. Enable the 15-minute poll and daily 90-day cleanup

```powershell
supabase db query --remote --file supabase/cron.sql
```

The poll job posts to the Vault-stored URL every 15 minutes, sends the project API key in `apikey`, and sends `x-cron-secret` from Vault. The cleanup job runs daily at 02:15 UTC and deletes leads whose `found_at` is more than 90 days old. Polling can be paused or resumed from the dashboard; paused invocations are recorded as `paused` without contacting Reddit or Claude.

`pg_net` temporarily queues request headers to deliver the call. Keep database access restricted and do not grant application roles access to `net.http_request_queue`.

## Optional: enable high-intent webhook alerts

Alerts are off by default. To enable them, set an HTTPS webhook URL as an Edge Function secret:

```powershell
supabase secrets set ALERT_WEBHOOK_URL="REPLACE_WITH_HTTPS_WEBHOOK_URL"
```

Then run this SQL in the Supabase SQL Editor:

```sql
update public.settings
set value = 'true'::jsonb, updated_at = now()
where key = 'alerts_enabled';
```

The poller sends a JSON `text` and `lead` payload only for newly inserted leads with intent score 8 or higher. Delivery failures appear in `poll_runs.errors`; they do not prevent other leads or subreddits from being processed. To disable alerts, set `alerts_enabled` back to `false` and optionally remove `ALERT_WEBHOOK_URL` from Edge Function secrets.

## Verify operations

- In the dashboard, confirm the polling control shows its current state, pause it, and verify subsequent `poll_runs` entries have status `paused`; resume it afterward.
- Check recent poll-run statuses and counts in the dashboard. For cron job health, inspect the Supabase Cron page or query `cron.job_run_details`.
- Confirm old test rows are removed only after the daily cleanup runs. Do not use real lead data for this check.
- With alerts disabled, confirm no webhook requests are sent. If enabling alerts, use a test webhook and confirm only a newly inserted score of 8 or higher triggers it.
- Test the dashboard with a non-allowlisted account; it must not read poll-run rows or call the polling-control RPCs successfully.
