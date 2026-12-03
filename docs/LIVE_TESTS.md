# LIVE TEST CHECKLIST

Run this ordered checklist only in a non-production Supabase project after `npm test` and `npm run build` pass. Use test accounts and disposable test records. Never paste secret values into this file, source code, browser developer tools, or logs.

## 1. Preflight and secret boundary

- [ ] Confirm `.env` remains ignored and `.env.example` contains names only; do not open any local `.env` file during this check.
- [ ] With `VITE_MOCK=true`, start the app and confirm fake login, in-memory subreddits, and fixture leads work without real service configuration.
- [ ] Build the frontend (`npm run build`) and inspect its output for server-only credential material. Confirm it contains no service-role key, Reddit client secret, Anthropic key, cron secret, or alert-webhook URL.
- [ ] Configure only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the hosted browser. Configure `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `CRON_SECRET`, and optional `ALERT_WEBHOOK_URL` only as Supabase Edge Function secrets.
- [ ] Before enabling polling, review Reddit's current Data API terms and verify the intended commercial use is permitted.

## 2. Schema, RLS, and allowlist

- [ ] Apply `schema.sql`; confirm RLS is enabled on `allowed_users`, `subreddits`, `leads`, `poll_runs`, and `settings`.
- [ ] Add one test Google email to `allowed_users` in the SQL Editor, normalized to lowercase.
- [ ] Sign in as that allowlisted account; confirm the dashboard loads and sign-out returns to the login screen.
- [ ] Sign in as a non-allowlisted Google account. Using direct Supabase REST/API calls with that account's session (not only the UI), verify it cannot select, insert, update, or delete rows in any application table and cannot invoke either polling-control RPC. Confirm the UI shows the denied screen and a sign-out button.
- [ ] As an allowlisted account, verify direct API access can read team data, add/delete subreddits, and update only a lead's `status` or `notes`; attempts to alter any other lead field must fail.

## 3. Subreddit management

- [ ] Add `r/name`, a full Reddit URL with a trailing slash, and a full Reddit URL with a query string. Confirm each saves the correct normalized subreddit name.
- [ ] Confirm malformed names, non-Reddit URLs, duplicate names, and mixed-case direct API inserts are rejected.
- [ ] Add 15 valid subreddits, then attempt a 16th through a direct database/API insert. Confirm the database rejects it, including under two concurrent insert attempts.
- [ ] Delete a test subreddit and confirm it disappears after reload.

## 4. Edge Function and ingestion

- [ ] Deploy `poll` with JWT verification disabled only as documented, then call it without or with an incorrect `x-cron-secret`; confirm it returns 401 and creates no poll run.
- [ ] Add three active test subreddits and invoke the function with the correct secret. Confirm it obtains an app-only token, requests at most 50 newest posts per subreddit from the official Reddit OAuth endpoint, and sends the descriptive User-Agent.
- [ ] Confirm keyword prefiltering and spam exclusion occur before Claude scoring. Confirm already-stored `post_id` values are skipped before scoring, and a second run stores no duplicates or re-scores them.
- [ ] Force one subreddit to be private/forbidden or rate-limited. Confirm the failure is recorded as a sanitized `poll_runs.errors` entry and remaining subreddits still complete.
- [ ] Confirm an empty listing completes successfully with accurate run counts and timestamps.

## 5. Claude scoring and lead workflow

- [ ] Confirm `intent_threshold=5` and `max_llm_calls_per_run=40` defaults work; test valid overrides and verify the per-run call cap and `scoring_skipped` count.
- [ ] Confirm saved leads contain only validated buyer scores at or above the threshold, with service, region, intent, reason, title, and Reddit link.
- [ ] Confirm job seekers, vendors/advertisements, non-buyers, malformed Claude replies, API failures, and below-threshold scores are skipped. Failures must be sanitized and must not stop later posts or subreddits.
- [ ] Change a lead through `new`, `replied`, `won`, and `ignored`, add distinct notes to multiple leads, reload, and confirm persistence.
- [ ] Combine service, region, status, minimum-intent, and subreddit filters. Confirm only matching leads remain, clearing filters restores the feed, and any filter change returns pagination to page one.
- [ ] Enter Reddit-sourced text containing HTML-like markup in a disposable lead and confirm it displays literally, never executes; confirm unsafe URL schemes do not become clickable links.

## 6. Scheduling, retention, and alerts

- [ ] Store the poll URL, public anon/publishable API key, and cron secret in Supabase Vault using the names in `docs/DEPLOY.md`; apply `supabase/cron.sql`.
- [ ] Confirm the poll cron runs every 15 minutes and the cleanup cron runs daily at 02:15 UTC. Confirm only Vault supplies the cron secret/header.
- [ ] Pause polling in the dashboard and confirm scheduled calls record a `paused` run without contacting Reddit or Claude; resume and confirm normal runs continue.
- [ ] Insert disposable leads on both sides of the 90-day boundary, run the cleanup in the test project, and confirm only leads older than 90 days by `found_at` are removed.
- [ ] With alerts disabled, confirm no webhook request occurs. If opting in, use a test HTTPS webhook and verify only newly inserted leads with intent 8 or higher trigger it; delivery failures must be sanitized and must not halt the run.
- [ ] Review the dashboard's recent run log as an allowlisted account and confirm it shows counts and sanitized error summaries only.
