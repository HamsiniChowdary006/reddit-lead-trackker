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
