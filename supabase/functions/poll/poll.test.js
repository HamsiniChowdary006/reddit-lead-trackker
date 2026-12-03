import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createPollHandler } from "./handler.js";
import {
  createRedditClient,
  REDDIT_USER_AGENT,
  RedditApiError,
} from "./reddit.js";

async function fixture(name) {
  const contents = await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
  return JSON.parse(contents);
}

function fixtureResponse(value, status = 200, headers = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function request() {
  return new Request("https://edge.example.test/poll", {
    method: "POST",
    headers: { "x-cron-secret": "fixture-cron-secret" },
  });
}

function makeDb({ subreddits = [], seenIds = [] } = {}) {
  const state = {
    run: null,
    completed: null,
    inserted: [],
    events: [],
  };
  return {
    state,
    async createPollRun(run) {
      state.run = run;
      state.events.push("create-run");
      return 42;
    },
    async getActiveSubreddits() {
      state.events.push("get-subreddits");
      return subreddits;
    },
    async getSeenPostIds(ids) {
      state.events.push("dedupe");
      state.seenQuery = ids;
      return seenIds;
    },
    async insertLeads(rows) {
      state.events.push("insert");
      state.inserted.push(...rows);
      return rows.length;
    },
    async completePollRun(id, result) {
      state.events.push("complete-run");
      state.completed = { id, ...result };
    },
  };
}

function silentLogger() {
  return { error() {} };
}

test("requests an app-only token and fetches at most 50 newest posts", async () => {
  const tokenFixture = await fixture("token_success.json");
  const listingFixture = await fixture("listing_success.json");
  const calls = [];
  const client = createRedditClient({
    clientId: "fixture-client-id",
    clientSecret: "fixture-client-secret",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return calls.length === 1
        ? fixtureResponse(tokenFixture)
        : fixtureResponse(listingFixture);
    },
  });

  const token = await client.getAppOnlyToken();
  const posts = await client.fetchNewestPosts("smallbusiness", 50, token);

  assert.equal(token, "fixture-app-token");
  assert.equal(posts.length, 6);
  assert.equal(calls[0].url, "https://www.reddit.com/api/v1/access_token");
  assert.equal(calls[0].init.body, "grant_type=client_credentials");
  assert.equal(calls[0].init.headers["User-Agent"], REDDIT_USER_AGENT);
  assert.equal(
    calls[1].url,
    "https://oauth.reddit.com/r/smallbusiness/new?limit=50",
  );
  assert.equal(calls[1].init.headers.Authorization, "Bearer fixture-app-token");
  assert.equal(calls[1].init.headers["User-Agent"], REDDIT_USER_AGENT);
});

test("surfaces rate-limit and private-subreddit fixture statuses", async () => {
  const rateLimitFixture = await fixture("rate_limit.json");
  const privateFixture = await fixture("private_subreddit.json");

  for (const [subreddit, responseFixture] of [
    ["smallbusiness", rateLimitFixture],
    ["privatecommunity", privateFixture],
  ]) {
    const client = createRedditClient({
      clientId: "fixture-client-id",
      clientSecret: "fixture-client-secret",
      fetchImpl: async () =>
        fixtureResponse(
          responseFixture.body,
          responseFixture.status,
          responseFixture.headers,
        ),
    });

    await assert.rejects(
      client.fetchNewestPosts(subreddit, 50, "fixture-app-token"),
      (error) =>
        error instanceof RedditApiError &&
        error.status === responseFixture.status,
    );
  }
});

test("prefilters spam, deduplicates IDs, and inserts only unseen candidates", async () => {
  const listingFixture = await fixture("listing_success.json");
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    seenIds: ["post-seen-1"],
  });
  const reddit = {
    async getAppOnlyToken() {
      return "fixture-app-token";
    },
    async fetchNewestPosts() {
      return listingFixture.data.children.map(({ data }) => data);
    },
  };
  const handler = createPollHandler({
    reddit,
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
    clock: () => new Date("2025-01-01T00:00:00.000Z"),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed");
  assert.equal(result.subs_checked, 1);
  assert.equal(result.posts_seen, 6);
  assert.equal(result.leads_added, 2);
  assert.deepEqual(db.state.seenQuery, [
    "post-good-1",
    "post-seen-1",
    "post-good-2",
  ]);
  assert.deepEqual(
    db.state.inserted.map((lead) => lead.post_id),
    ["post-good-1", "post-good-2"],
  );
  assert.equal(db.state.inserted[0].status, "new");
  assert.equal(db.state.inserted[0].service, undefined);
  assert.ok(db.state.events.indexOf("dedupe") < db.state.events.indexOf("insert"));
  assert.equal(db.state.completed.status, "completed");
});

test("logs a 403 for one private subreddit and continues polling the next", async () => {
  const tokenFixture = await fixture("token_success.json");
  const privateFixture = await fixture("private_subreddit.json");
  const listingFixture = await fixture("listing_success.json");
  const db = makeDb({
    subreddits: [{ name: "privatecommunity" }, { name: "smallbusiness" }],
    seenIds: ["post-seen-1"],
  });
  const reddit = createRedditClient({
    clientId: "fixture-client-id",
    clientSecret: "fixture-client-secret",
    fetchImpl: async (url) => {
      const requestUrl = new URL(String(url));
      if (requestUrl.pathname.endsWith("/access_token")) {
        return fixtureResponse(tokenFixture);
      }
      if (requestUrl.pathname.includes("/r/privatecommunity/")) {
        return fixtureResponse(
          privateFixture.body,
          privateFixture.status,
          privateFixture.headers,
        );
      }
      return fixtureResponse(listingFixture);
    },
  });
  const handler = createPollHandler({
    reddit,
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed_with_errors");
  assert.equal(result.subs_checked, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].subreddit, "privatecommunity");
  assert.equal(result.errors[0].status, 403);
  assert.equal(db.state.inserted.length, 2);
  assert.equal(db.state.completed.status, "completed_with_errors");
});

test("a rate-limited subreddit is logged while an empty listing completes", async () => {
  const tokenFixture = await fixture("token_success.json");
  const rateLimitFixture = await fixture("rate_limit.json");
  const emptyFixture = await fixture("empty_listing.json");
  const db = makeDb({
    subreddits: [{ name: "limitedcommunity" }, { name: "quietcommunity" }],
  });
  const reddit = createRedditClient({
    clientId: "fixture-client-id",
    clientSecret: "fixture-client-secret",
    fetchImpl: async (url) => {
      const requestUrl = new URL(String(url));
      if (requestUrl.pathname.endsWith("/access_token")) {
        return fixtureResponse(tokenFixture);
      }
      if (requestUrl.pathname.includes("/r/limitedcommunity/")) {
        return fixtureResponse(
          rateLimitFixture.body,
          rateLimitFixture.status,
          rateLimitFixture.headers,
        );
      }
      return fixtureResponse(emptyFixture);
    },
  });
  const handler = createPollHandler({
    reddit,
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed_with_errors");
  assert.equal(result.errors[0].status, 429);
  assert.equal(result.posts_seen, 0);
  assert.equal(result.leads_added, 0);
  assert.deepEqual(db.state.inserted, []);
});

test("rejects unauthorized and non-POST requests without creating a run", async () => {
  const db = makeDb();
  const handler = createPollHandler({
    reddit: {},
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const unauthorized = await handler(
    new Request("https://edge.example.test/poll", { method: "POST" }),
  );
  const wrongMethod = await handler(
    new Request("https://edge.example.test/poll", {
      method: "GET",
      headers: { "x-cron-secret": "fixture-cron-secret" },
    }),
  );

  assert.equal(unauthorized.status, 401);
  assert.equal(wrongMethod.status, 405);
  assert.equal(db.state.run, null);
});
