import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("./", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("schema enables RLS and has allowlist-scoped policies for every application table", async () => {
  const schema = await source("schema.sql");
  for (const table of ["allowed_users", "subreddits", "leads", "poll_runs", "settings"]) {
    assert.match(schema, new RegExp(`alter table public\\.${table} enable row level security;`));
  }
  for (const table of ["subreddits", "leads", "poll_runs"]) {
    assert.match(schema, new RegExp(`on public\\.${table} for (?:select|insert|delete|update) to authenticated[\\s\\S]*?is_member\\(\\)`));
  }
  assert.match(schema, /revoke all on table public\.allowed_users, public\.subreddits, public\.leads,/);
});

test("the database enforces the subreddit cap and lead workflow fields", async () => {
  const schema = await source("schema.sql");
  assert.match(schema, /pg_advisory_xact_lock\(19071984, 15\)/);
  assert.match(schema, /if current_total >= 15 then/);
  assert.match(schema, /grant select, update \(status, notes\) on table public\.leads to authenticated;/);
  assert.match(schema, /status in \('new', 'replied', 'won', 'ignored'\)/);
});

test("the UI renders Reddit data as text and rejects unsafe lead URLs", async () => {
  const main = await source("src/main.js");
  assert.doesNotMatch(main, /(?:innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML)/);
  assert.match(main, /node\.textContent = String\(text\)/);
  assert.match(main, /url\.protocol === "https:" \|\| url\.protocol === "http:"/);
});

test("only read-only Reddit endpoints exist and poll errors are sanitized", async () => {
  const reddit = await source("supabase/functions/poll/reddit.js");
  const handler = await source("supabase/functions/poll/handler.js");
  assert.match(reddit, /api\/v1\/access_token/);
  assert.match(reddit, /oauth\.reddit\.com\/r\//);
  assert.doesNotMatch(reddit, /\/(?:api\/comment|api\/submit|api\/compose|message\/compose)\b/i);
  assert.match(reddit, /"User-Agent": userAgent/);
  assert.match(handler, /message: safeErrorMessage\(stage, error\)/);
  assert.doesNotMatch(handler, /message: error instanceof Error \? error\.message/);
});
