# LIVE TEST CHECKLIST

## M2: Dashboard shell

- [ ] Set `VITE_MOCK=false`, configure the Supabase URL and anon key, and enable Google OAuth with the correct callback and local/production redirect URLs.
- [ ] Sign in with an allowlisted Google account; confirm the dashboard loads and sign-out returns to the login screen.
- [ ] Sign in with a non-allowlisted Google account; confirm the access-denied message identifies the signed-in account and provides sign-out.
- [ ] Add a subreddit using `r/name` and a Reddit URL with a trailing slash and query string; confirm the normalized subreddit is listed.
- [ ] Confirm invalid input and duplicates show clear errors, delete removes a subreddit, and the 16th insert is rejected by the database.
- [ ] Confirm the empty lead state, light/dark toggle, and narrow mobile layout render correctly.

## M3: Reddit ingestion

- [ ] Set `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` as Supabase Edge Function secrets; never expose them in the frontend.
- [ ] Deploy the `poll` Edge Function and confirm requests without the matching `x-cron-secret` header are rejected.
- [ ] Add at least one active subreddit, invoke the function, and confirm it requests the newest 50 posts using the Reddit app-only token and descriptive User-Agent.
- [ ] Confirm only keyword-matched, non-spam posts are inserted and a second run does not insert duplicate `post_id` rows.
- [ ] Confirm a private/forbidden or rate-limited subreddit is recorded in `poll_runs.errors` while other subreddits continue.
- [ ] Confirm an empty subreddit response completes successfully and `poll_runs` records counts, status, timestamps, and errors.

## M4: Claude scoring

- [ ] Set `ANTHROPIC_API_KEY` as a Supabase Edge Function secret and confirm it is not present in the frontend bundle or logs.
- [ ] Confirm `settings.intent_threshold` defaults to `5` and `settings.max_llm_calls_per_run` defaults to `40`; test a valid override for each.
- [ ] Run ingestion with eligible buyer posts and confirm saved rows contain validated `buyer`, `service`, `region`, `intent_score`, and `reason` values.
- [ ] Confirm job seekers, vendor advertisements, non-buyers, and buyer scores below the configured threshold are not saved.
- [ ] Confirm `poll_runs.llm_calls` never exceeds the configured cap and `scoring_skipped` reports eligible posts left unscored.
- [ ] Cause a malformed Claude response and an API error; confirm each is logged and skipped while later posts and subreddits continue.

## M5: Filters and workflow

- [ ] In mock mode, confirm the lead counts summary matches fixture statuses and updates after changing status; verify note/status edits remain during filtering and pagination (mock data resets on reload).
- [ ] Combine service, region, status, minimum intent, and subreddit filters; confirm only matching leads remain and clearing filters restores the feed.
- [ ] In the hosted app, change a lead through new, replied, won, and ignored; confirm each status is retained after reload.
- [ ] In the hosted app, add and save notes to multiple leads; confirm each note remains attached to its own lead after reload.
- [ ] With more than one page of leads, navigate forward and backward; confirm filters reset pagination to the first page.
- [ ] In the hosted app, confirm status and note updates persist through RLS using an allowlisted account and are denied for a non-allowlisted account.
