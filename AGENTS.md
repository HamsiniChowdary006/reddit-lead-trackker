# AGENTS.md (also save as CLAUDE.md for Claude Code)

Project: Reddit Lead Tracker. Read `PRD.md` before doing anything. `schema.sql`, `index.html` and `supabase/functions/poll/index.ts` are a rough reference draft you may reuse or improve.

## Rules
- Follow the milestone order in PRD.md section 10. Finish and verify one milestone before the next.
- Never put the Supabase service role key, Reddit secret, or Anthropic key in frontend code, committed files or logs. Use `supabase secrets set` for hosted secrets; keep local values in the user-managed, gitignored `.env`. Provide `.env.example`.
- Never read, print, log, or ask for secret values. Use environment variable names only; the user sets real values themselves.
- Do not open `.env` files. Only `.env.example` may be edited.
- Build every feature to run without real keys. `VITE_MOCK=true` (or an equivalent) must provide fake login, in-memory subreddits, and fixture leads.
- Edge functions must accept injectable Reddit, Claude, and database clients, with fixture-based unit tests.
- Every milestone must include automated tests that run offline with `npm test`, and append a short `LIVE TEST CHECKLIST` to `docs/LIVE_TESTS.md` listing what the user must verify after setting real keys.
- Every table must have RLS enabled. Test access with a non-allowlisted account.
- The app is read-only toward Reddit: no posting, commenting or messaging code.
- Use the official Reddit API only. Always send a descriptive User-Agent. No scraping.
- Dedupe and keyword-prefilter before any LLM call.
- Escape all Reddit-sourced text before rendering (XSS).
- Keep dependencies minimal; pin versions.
- After each milestone: list what changed, how to run it, and how to test it.

## Stack
Supabase (Postgres, Auth with Google, Edge Functions in Deno, pg_cron + pg_net), static frontend (plain JS or React + Vite), Claude API for scoring.

## Definition of done
All acceptance criteria in PRD.md section 9 pass.
