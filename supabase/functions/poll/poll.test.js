import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  ClaudeApiError,
  ClaudeParseError,
  parseClaudeScore,
} from "./claude.js";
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

function makeDb({
  subreddits = [],
  seenIds = [],
  settings = {},
  pollingEnabled = true,
} = {}) {
  const state = {
    run: null,
    completed: null,
    inserted: [],
    events: [],
    pollingEnabled,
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
    async getPollingEnabled() {
      state.events.push("get-polling-enabled");
      return state.pollingEnabled;
    },
    async getScoringSettings() {
      state.events.push("get-scoring-settings");
      return settings;
    },
    async getSeenPostIds(ids) {
      state.events.push("dedupe");
      state.seenQuery = ids;
      return seenIds;
    },
    async insertLeads(rows) {
      state.events.push("insert");
      state.inserted.push(...rows);
      return rows.map(({ post_id }) => post_id);
    },
    async completePollRun(id, result) {
      state.events.push("complete-run");
      state.completed = { id, ...result };
    },
  };
}

function silentLogger() {
  return { error() {}, warn() {} };
}

function makeClaude(
  score = {
    buyer: true,
    service: "scheduling_followup",
    region: "US",
    intent: 7,
    reason: "The business needs follow-up automation.",
  },
) {
  return {
    async scorePost() {
      return score;
    },
  };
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
  const scoreCalls = [];
  const reddit = {
    async getAppOnlyToken() {
      return "fixture-app-token";
    },
    async fetchNewestPosts() {
      return listingFixture.data.children.map(({ data }) => data);
    },
  };
  const claude = {
    async scorePost(post) {
      scoreCalls.push(post);
      return makeClaude().scorePost();
    },
  };
  const handler = createPollHandler({
    reddit,
    claude,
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
  assert.equal(result.llm_calls, 2);
  assert.equal(result.scoring_skipped, 0);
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
  assert.equal(db.state.inserted[0].service, "scheduling_followup");
  assert.equal(db.state.inserted[0].intent_score, 7);
  assert.deepEqual(
    scoreCalls.map(({ title }) => title),
    [
      "Need help automating customer follow-ups",
      "Looking for a workflow to manage leads",
    ],
  );
  assert.ok(db.state.events.indexOf("dedupe") < db.state.events.indexOf("insert"));
  assert.equal(db.state.completed.status, "completed");
});

test("scores only eligible posts, rejects obvious non-buyers, and applies the saved threshold", async () => {
  const listingFixture = await fixture("scoring_candidates.json");
  const jobSeekerFixture = await fixture("claude_job_seeker.json");
  const advertisementFixture = await fixture("claude_advertisement.json");
  const buyerFixture = await fixture("claude_fenced_score.json");
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    settings: { intent_threshold: 6, max_llm_calls_per_run: 40 },
  });
  const scoredPosts = [];
  const scoreFixtures = [
    buyerFixture,
    jobSeekerFixture,
    advertisementFixture,
    {
      content: [
        {
          type: "text",
          text: '{"buyer":true,"service":"custom_automation","region":"US","intent":4,"reason":"The need is low priority."}',
        },
      ],
    },
  ];
  const claude = {
    async scorePost(post) {
      scoredPosts.push(post);
      db.state.events.push(`score:${post.title}`);
      return parseClaudeScore(scoreFixtures[scoredPosts.length - 1].content[0].text);
    },
  };
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return listingFixture.data.children.map(({ data }) => data);
      },
    },
    claude,
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.llm_calls, 4);
  assert.equal(result.leads_added, 1);
  assert.deepEqual(
    scoredPosts.map(({ title }) => title),
    [
      "Need help with an automation workflow",
      "Looking for opportunities as an automation developer",
      "Promoted: automate your workflow with our consultancy",
      "Curious about automation for a small team",
    ],
  );
  assert.equal(db.state.inserted[0].post_id, "candidate-buyer");
  assert.equal(db.state.inserted[0].intent_score, 7);
  assert.equal(db.state.inserted[0].region, "US");
  assert.equal(db.state.inserted[0].service, "scheduling_followup");
  assert.ok(
    db.state.events.indexOf("dedupe") <
      db.state.events.indexOf("score:Need help with an automation workflow"),
  );
});

test("skips malformed and API-failed scores but continues scoring the remaining posts", async () => {
  const listingFixture = await fixture("scoring_candidates.json");
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    settings: { intent_threshold: 6 },
  });
  let calls = 0;
  const claude = {
    async scorePost() {
      calls += 1;
      if (calls === 1) throw new ClaudeParseError();
      if (calls === 2) throw new ClaudeApiError("message", 503);
      if (calls === 4) {
        return {
          buyer: true,
          service: "custom_automation",
          region: "US",
          intent: 4,
          reason: "The need is low priority.",
        };
      }
      return makeClaude().scorePost();
    },
  };
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return listingFixture.data.children.map(({ data }) => data);
      },
    },
    claude,
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed_with_errors");
  assert.equal(result.llm_calls, 4);
  assert.equal(result.errors.length, 2);
  assert.equal(result.errors[0].stage, "score");
  assert.equal(result.errors[0].post_id, "candidate-buyer");
  assert.equal(result.errors[1].status, 503);
  assert.equal(result.leads_added, 1);
  assert.equal(db.state.inserted[0].post_id, "candidate-ad");
});

test("caps scoring calls per run and uses the default intent threshold", async () => {
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    settings: { max_llm_calls_per_run: 2 },
  });
  const scored = [];
  const defaultThresholdScore = {
    buyer: true,
    service: "custom_automation",
    region: "unknown",
    intent: 5,
    reason: "The business has a relevant need.",
  };
  const posts = Array.from({ length: 5 }, (_, index) => ({
    id: `cap-post-${index}`,
    title: `Need help with automation workflow ${index}`,
    selftext: "Manual follow-up takes too much time.",
    author: "fixture_user",
    permalink: `/r/smallbusiness/comments/cap-post-${index}/workflow/`,
    created_utc: 1700000100 + index,
  }));
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return posts;
      },
    },
    claude: {
      async scorePost(post) {
        scored.push(post);
        return defaultThresholdScore;
      },
    },
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(result.llm_calls, 2);
  assert.equal(result.scoring_skipped, 3);
  assert.equal(result.leads_added, 2);
  assert.equal(scored.length, 2);
  assert.equal(db.state.completed.llm_calls, 2);
});

test("uses a default cap of 40 Claude calls per poll run", async () => {
  const db = makeDb({ subreddits: [{ name: "smallbusiness" }] });
  const scored = [];
  const posts = Array.from({ length: 45 }, (_, index) => ({
    id: `default-cap-post-${index}`,
    title: `Need help with automation workflow ${index}`,
    selftext: "Manual follow-up takes too much time.",
    author: "fixture_user",
    permalink: `/r/smallbusiness/comments/default-cap-post-${index}/workflow/`,
    created_utc: 1700000200 + index,
  }));
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return posts;
      },
    },
    claude: {
      async scorePost(post) {
        scored.push(post);
        return makeClaude().scorePost();
      },
    },
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(result.llm_calls, 40);
  assert.equal(result.scoring_skipped, 5);
  assert.equal(result.leads_added, 40);
  assert.equal(scored.length, 40);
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
    claude: makeClaude(),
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
    claude: makeClaude(),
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
    claude: makeClaude(),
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

test("records paused poll runs without requesting Reddit or Claude", async () => {
  const db = makeDb({ pollingEnabled: false });
  let redditCalls = 0;
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        redditCalls += 1;
        throw new Error("Reddit must not be called while polling is paused.");
      },
    },
    claude: makeClaude(),
    db,
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "paused");
  assert.equal(result.subs_checked, 0);
  assert.equal(redditCalls, 0);
  assert.equal(db.state.completed.status, "paused");
  assert.ok(db.state.events.includes("complete-run"));
  assert.ok(!db.state.events.includes("get-subreddits"));
});

test("alerts only newly inserted leads with intent scores of at least eight", async () => {
  const listingFixture = await fixture("alert_leads.json");
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    settings: { alerts_enabled: true },
  });
  const alerted = [];
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return listingFixture.data.children.map(({ data }) => data);
      },
    },
    claude: {
      async scorePost({ title }) {
        return {
          buyer: true,
          service: "custom_automation",
          region: "US",
          intent: title.includes("high intent") ? 8 : 7,
          reason: "The business needs help with an automation workflow.",
        };
      },
    },
    db,
    alert: {
      async sendLead(lead) {
        alerted.push(lead.post_id);
      },
    },
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.leads_added, 2);
  assert.deepEqual(alerted, ["alert-high"]);
});

test("keeps alerts disabled when the setting is absent", async () => {
  const listingFixture = await fixture("alert_leads.json");
  const db = makeDb({ subreddits: [{ name: "smallbusiness" }] });
  let alertCalls = 0;
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return listingFixture.data.children.map(({ data }) => data);
      },
    },
    claude: {
      async scorePost() {
        return {
          buyer: true,
          service: "custom_automation",
          region: "US",
          intent: 9,
          reason: "The business needs help with an automation workflow.",
        };
      },
    },
    db,
    alert: {
      async sendLead() {
        alertCalls += 1;
      },
    },
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.status, "completed");
  assert.equal(alertCalls, 0);
});

test("logs alert delivery failures and continues sending later high-intent alerts", async () => {
  const listingFixture = await fixture("alert_leads.json");
  const db = makeDb({
    subreddits: [{ name: "smallbusiness" }],
    settings: { alerts_enabled: true },
  });
  const attempted = [];
  const handler = createPollHandler({
    reddit: {
      async getAppOnlyToken() {
        return "fixture-app-token";
      },
      async fetchNewestPosts() {
        return listingFixture.data.children.map(({ data }) => data);
      },
    },
    claude: {
      async scorePost() {
        return {
          buyer: true,
          service: "custom_automation",
          region: "US",
          intent: 9,
          reason: "The business needs help with an automation workflow.",
        };
      },
    },
    db,
    alert: {
      async sendLead(lead) {
        attempted.push(lead.post_id);
        if (lead.post_id === "alert-high") {
          const error = new Error("Alert request failed with HTTP 503.");
          error.status = 503;
          throw error;
        }
      },
    },
    cronSecret: "fixture-cron-secret",
    logger: silentLogger(),
  });

  const response = await handler(request());
  const result = await response.json();

  assert.equal(result.status, "completed_with_errors");
  assert.deepEqual(attempted, ["alert-high", "alert-also-high"]);
  assert.equal(result.errors[0].stage, "alert");
  assert.equal(result.errors[0].post_id, "alert-high");
  assert.equal(result.errors[0].status, 503);
  assert.equal(result.leads_added, 2);
});
