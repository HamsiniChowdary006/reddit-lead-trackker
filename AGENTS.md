# AGENTS.md (also save as CLAUDE.md for Claude Code)

Project: Reddit Lead Tracker. Read `PRD.md` before doing anything. `schema.sql`, `index.html` and `supabase/functions/poll/index.ts` are a rough reference draft you may reuse or improve.

## Rules
- Follow the milestone order in PRD.md section 10. Finish and verify one milestone before the next.
- Never put the Supabase service role key, Reddit secret, or Anthropic key in frontend code, committed files or logs. Use `supabase secrets set` and `.env` (gitignored). Provide `.env.example`.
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
