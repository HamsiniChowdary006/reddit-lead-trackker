# PRD: Reddit Lead Tracker (AgentsForYou)

## 1. Summary
A private, team-only web dashboard that monitors a small set of subreddits, detects posts where someone has a problem our AI agent services solve, scores them with an LLM, and lists them as leads. Humans then reply manually and helpfully. The tool never posts, comments, or DMs.

## 2. Background and goal
AgentsForYou is run by a small team of CS students building custom AI agents. Subreddits ban promotional posts, so we find people already asking for help and answer them genuinely.

**Goal:** surface 5-20 relevant, high-intent leads per day from up to 15 subreddits, mostly from US, UK, Canada and Australia.

**Non-goals (v1):** auto-posting or auto-DMing, scraping outside the official Reddit API, CRM features, multi-tenant/SaaS use, mobile app.

## 3. Users
Team members (2-5 people) on an allowlist. Sign-in with Google OAuth only. Anyone not on the allowlist sees nothing.

## 4. Services we match posts to
`sales_retention`, `voice_calling`, `custom_automation`, `scheduling_followup`, `customer_support`, `operations_reporting`, `lead_gen_qualification`, `multi_agent`

## 5. Functional requirements

### FR1: Auth and access
- Google OAuth via Supabase Auth.
- Access limited to emails in `allowed_users`. Enforced by Postgres RLS, not just the UI.
- Unlisted users get a clear "not on the allowed list" screen and a sign-out button.

### FR2: Subreddit management
- Add a subreddit by pasting a URL (`https://www.reddit.com/r/name/`) or `r/name`. Parse and validate the name.
- Hard cap of 15 subreddits, enforced in the database.
- Delete a subreddit. Prevent duplicates. Optional pause (`active=false`).
- Show a clear error when the limit is hit or the name is invalid or does not exist.

### FR3: Ingestion (scheduled)
- A Supabase Edge Function runs every 15 minutes (pg_cron + pg_net), protected by a secret header.
- For each active subreddit: fetch the 50 newest posts through the official Reddit API (OAuth app-only token).
- Prefilter by keyword (pain and intent phrases) and exclude spam patterns ("we offer", "DM me", "for hire", job-seekers).
- Skip posts already stored (dedupe by `post_id`) before any LLM call.

### FR4: LLM scoring
- Send title + first ~1500 chars of body to the Claude API (a small, fast model).
- Required JSON output: `buyer` (bool), `service`, `region` (US/UK/CA/AU/unknown), `intent` (0-10), `reason` (one sentence).
- Save only posts where `buyer = true` and `intent >= 5` (threshold configurable).
- Handle malformed JSON and API errors by skipping the post and logging, never crashing the run.

### FR5: Lead dashboard
- Feed of leads, newest first, with subreddit, service, region, intent score, reason, title and link to the Reddit post.
- Filters: service, region, status, minimum intent, subreddit.
- Status workflow: `new` -> `replied` -> `won` or `ignored`. Free-text notes per lead.
- Region filter defaults to US, UK, CA, AU plus unknown.
- Loads fast, usable on mobile, supports light and dark mode.

### FR6: Settings (v1.1)
- Editable keyword lists, intent threshold, polling on/off.
- Optional alerts (Slack/Telegram/email) for leads with intent >= 8.

## 6. Non-functional requirements
- **Privacy:** RLS on every table. Anon key in the browser only. Service role, Reddit secret and Anthropic key live only in Edge Function secrets, never in the frontend or git.
- **Compliance:** use the official Reddit API with a descriptive User-Agent, respect rate limits, store only what is needed, and delete leads older than 90 days (scheduled job). Check Reddit's current Data API terms for commercial use before relying on this.
- **Cost:** dedupe and prefilter before LLM calls. Target under a few dollars per month.
- **Reliability:** idempotent runs; one failing subreddit must not stop the others.
- **Simplicity:** no framework required for v1; a single-page app is fine.

## 7. Data model
- `allowed_users(email pk)`
- `subreddits(name pk, active, added_at)`; max 15 rows
- `leads(post_id pk, subreddit, title, body, url, author, created_utc, service, region, intent_score, reason, status, notes, found_at)`
- Optional: `settings(key, value)`, `poll_runs(id, started_at, subs_checked, posts_seen, leads_added, errors)`

A reference `schema.sql` is included.

## 8. Architecture
```
Browser (static SPA, Supabase JS + Google OAuth)
   |  RLS-protected reads/writes (anon key + user session)
Supabase Postgres  <--- service role ---  Edge Function "poll"  <--- pg_cron (15 min)
                                               |-- Reddit API (OAuth app-only)
                                               |-- Claude API (scoring)
```
Hosting: any static host (Vercel, Netlify, Cloudflare Pages, Supabase Storage).

## 9. Acceptance criteria
1. A non-allowlisted Google account cannot read or write any row (verified with direct API calls, not just the UI).
2. Adding a 16th subreddit fails at the database level.
3. A pasted Reddit URL (with or without trailing slash or query string) adds the right subreddit.
4. A test run on 3 subreddits stores only new, scored, deduped leads and does not re-score existing posts.
5. No secret appears in the frontend bundle or the repo.
6. Status changes persist and filters combine correctly.
7. A failure in one subreddit fetch or one LLM call is logged and the run still completes.

## 10. Milestones
1. **M1:** Supabase project, schema, RLS, Google OAuth, allowlist.
2. **M2:** Dashboard shell: login, subreddit add/delete, empty lead feed.
3. **M3:** Poll function: Reddit fetch, prefilter, dedupe, insert (no LLM yet).
4. **M4:** LLM scoring, region detection, threshold.
5. **M5:** Filters, statuses, notes, polish.
6. **M6:** Cron schedule, run log, 90-day cleanup, optional alerts.

## 11. Risks and open questions
- Reddit API access approval and commercial-use terms (confirm before launch).
- Region inference is probabilistic; treat as a soft filter.
- Builder-heavy subreddits (r/n8n, r/automation) are noisy; may need stricter thresholds.
- Subreddit self-promo rules vary: replies must be genuinely helpful, with disclosure of who we are.
