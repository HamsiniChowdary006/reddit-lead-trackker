# Reddit Lead Tracker

A private dashboard for a small team to find Reddit posts from people asking for help with business workflows that could be addressed by AI-agent services. The app collects and scores candidate posts, then lets a human review and manage them as leads.

The tracker is **read-only toward Reddit**: it does not post, comment, or send messages. It uses Reddit's official API, filters and deduplicates posts before scoring, and protects team data with Supabase authentication and row-level security (RLS).

## Features

- Google sign-in with access restricted to emails in the `allowed_users` table.
- Add and remove up to 15 subreddits using `r/name` or a Reddit subreddit URL.
- Poll the newest 50 posts in each active subreddit via the Reddit app-only OAuth API.
- Keyword-prefilter, spam exclusion, and `post_id` deduplication before Claude scoring.
- Score candidate posts for buyer intent, service, and region. By default, only buyers with intent scores of 5 or higher are saved, and each poll run is capped at 40 Claude calls.
- Browse leads with service, region, status, minimum-intent, and subreddit filters.
- Update lead status (`new`, `replied`, `won`, or `ignored`) and save notes.
- View counts and recent poll-run activity; pause or resume polling from the dashboard.
- Optional HTTPS webhook alerts for newly saved leads scoring 8 or higher. Alerts are disabled by default.
- Scheduled 15-minute polling and daily cleanup of leads older than 90 days.
- Mock mode with a fake login, in-memory subreddit list, and fixture leads so the dashboard works without API keys.

## Stack

- Static frontend: plain JavaScript, Vite, and Supabase JavaScript client.
- Backend: Supabase Postgres, Auth, RLS, and Edge Functions running on Deno.
- Ingestion and scoring: Reddit Data API and Anthropic Claude.
- Scheduling and cleanup: Supabase `pg_cron`, `pg_net`, and Vault.
- Tests: Node.js built-in test runner; fixtures are used so tests run offline.

## Run locally (mock mode)

Mock mode is enabled by default unless `VITE_MOCK=false` is set. No Supabase, Google, Reddit, or Anthropic credentials are needed to try the dashboard.

Requirements:

- Node.js supported by Vite 8 (Node.js 20.19+ or 22.12+).
- npm.

From the repository root:

```powershell
npm ci
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). Choose **Continue as demo team member** to explore the dashboard. Use **Preview the blocked-account screen** to see the allowlist-denied experience.

Mock data is held in memory: edits to statuses, notes, and subreddits are not persisted across reloads. Mock mode does not contact Supabase or external APIs.

## Development commands

```powershell
# Run all offline tests
npm test

# Create a production frontend build
npm run build

# Start the local Vite development server
npm run dev
```

## Use a real Supabase project

The hosted app requires Supabase Auth and database setup. Apply [`schema.sql`](./schema.sql), configure Google OAuth and the approved email allowlist, and use the deployment guide for Edge Function secrets, deployment, Vault, and cron setup.

For frontend access, create a local `.env` file (ignored by Git) with the public frontend settings:

```dotenv
VITE_MOCK=false
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Set the project URL and public anon/publishable key in your local environment. The browser may use only the public key; **never place the Supabase service-role key, Reddit client secret, Anthropic API key, or cron secret in frontend variables or source files**. Configure Google OAuth client credentials in Supabase Auth. Configure server-side credentials as Supabase Edge Function secrets, following [`docs/DEPLOY.md`](./docs/DEPLOY.md).

Before enabling scheduled polling, review Reddit's current Data API terms and confirm your intended use is permitted.

### Supabase setup at a glance

1. Create a Supabase project and configure Google as an Auth provider.
2. Apply [`schema.sql`](./schema.sql) to create the tables, RLS policies, access-control functions, and default settings.
3. Add approved team email addresses to `public.allowed_users` using the Supabase SQL Editor.
4. Configure Edge Function secrets and deploy `poll`.
5. Add the required named values to Supabase Vault, then apply [`supabase/cron.sql`](./supabase/cron.sql) to schedule polling and retention cleanup.
6. Follow the detailed commands and verification checklist in [`docs/DEPLOY.md`](./docs/DEPLOY.md) and [`docs/LIVE_TESTS.md`](./docs/LIVE_TESTS.md).

The allowlist is enforced by Postgres RLS, not only by the UI. Verify access with a non-allowlisted Google account before relying on the deployment.

## Polling and scoring defaults

The schema seeds these settings:

| Setting | Default | Description |
| --- | --- | --- |
| `intent_threshold` | `5` | Minimum intent score for a lead to be saved. |
| `max_llm_calls_per_run` | `40` | Maximum Claude scoring calls in one poll run. |
| `polling_enabled` | `true` | Whether the poll function processes active subreddits. |
| `alerts_enabled` | `false` | Whether high-intent webhook notifications are sent. |

Pausing polling from the dashboard leaves the cron schedule in place but causes poll invocations to log a `paused` run without contacting Reddit or Claude. Alerts require both `alerts_enabled` and an `ALERT_WEBHOOK_URL` Edge Function secret; leave them disabled unless you intentionally configure a trusted HTTPS webhook.

## Data and security notes

- All application tables enable RLS. Allowlisted users can manage tracked subreddits, read leads and run logs, update lead workflow fields, and use the polling controls.
- The service-role key, Reddit secret, Anthropic key, cron secret, and optional webhook URL are server-side only.
- Local `.env` files are ignored by Git. Never commit secrets, paste them into source code, or print them in logs.
- Reddit-derived text is rendered as text rather than inserted as HTML.
- The poller does not call Claude for duplicate or prefiltered-out posts. It isolates subreddit and scoring failures so a single failure does not stop the rest of a run.
- Scheduled cleanup deletes leads more than 90 days old based on `found_at`.
- The app helps identify conversations; people are responsible for reviewing leads and following each subreddit's rules when replying.

## Repository map

```text
.
├── docs/
│   ├── DEPLOY.md             # Hosted Supabase deployment commands
│   └── LIVE_TESTS.md         # Manual checks for hosted integrations
├── src/
│   ├── main.js               # Dashboard, authentication, and Supabase UI
│   ├── lead-feed.js          # Lead filters, status counts, pagination
│   ├── lead-feed.test.js     # Offline filter/workflow utility tests
│   ├── subreddit.js          # Subreddit input validation and list rules
│   └── styles.css            # Responsive light/dark dashboard styles
├── supabase/
│   ├── cron.sql              # 15-minute polling and daily cleanup schedules
│   └── functions/poll/
│       ├── index.ts          # Deno Edge Function entry point
│       ├── handler.js        # Injectable poll orchestration
│       ├── reddit.js         # Reddit API client
│       ├── claude.js         # Claude scoring client and response validation
│       └── alert.js          # Optional high-intent webhook client
├── schema.sql                # Tables, RLS, access functions, and defaults
├── .env.example              # Environment variable names; no real credentials
└── package.json              # Pinned npm dependencies and scripts
```

Tests and saved API fixtures are colocated with the corresponding modules under `src/` and `supabase/functions/poll/`.

## Milestones and project requirements

The implementation follows the milestone sequence in [`PRD.md`](./PRD.md): schema and access control, dashboard shell, Reddit ingestion, Claude scoring, lead workflow, and scheduled operations. For acceptance criteria and manual live verification, see the PRD and [`docs/LIVE_TESTS.md`](./docs/LIVE_TESTS.md).
