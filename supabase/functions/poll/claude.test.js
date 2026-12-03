import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  ANTHROPIC_API_VERSION,
  ClaudeApiError,
  ClaudeParseError,
  createClaudeClient,
  DEFAULT_CLAUDE_MODEL,
  parseClaudeScore,
  SCORING_OUTPUT_SCHEMA,
} from "./claude.js";

async function fixture(name) {
  const contents = await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
  return JSON.parse(contents);
}

function fixtureResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("requests strict JSON output and tolerantly parses a fenced score", async () => {
  const responseFixture = await fixture("claude_fenced_score.json");
  let requestUrl;
  let requestInit;
  const claude = createClaudeClient({
    apiKey: "fixture-anthropic-key",
    fetchImpl: async (url, init) => {
      requestUrl = String(url);
      requestInit = init;
      return fixtureResponse(responseFixture);
    },
  });
  const score = await claude.scorePost({
    subreddit: "smallbusiness",
    title: "Need help with follow-up",
    body: "x".repeat(1600),
  });

  assert.equal(requestUrl, "https://api.anthropic.com/v1/messages");
  assert.equal(requestInit.headers["anthropic-version"], ANTHROPIC_API_VERSION);
  assert.equal(requestInit.headers["x-api-key"], "fixture-anthropic-key");
  const body = JSON.parse(requestInit.body);
  assert.equal(body.model, DEFAULT_CLAUDE_MODEL);
  assert.deepEqual(body.output_config.format.schema, SCORING_OUTPUT_SCHEMA);
  assert.equal(JSON.parse(body.messages[0].content).body.length, 1500);
  assert.deepEqual(score, {
    buyer: true,
    service: "scheduling_followup",
    region: "US",
    intent: 7,
    reason: "The business needs a reliable follow-up workflow.",
  });
});

test("parses saved non-buyer fixtures for job seekers and advertisements", async () => {
  for (const name of ["claude_job_seeker.json", "claude_advertisement.json"]) {
    const responseFixture = await fixture(name);
    const score = parseClaudeScore(responseFixture.content[0].text);
    assert.equal(score.buyer, false);
    assert.equal(score.service, "none");
  }
});

test("rejects malformed Claude JSON without exposing the response text", async () => {
  const responseFixture = await fixture("claude_malformed.json");
  const claude = createClaudeClient({
    apiKey: "fixture-anthropic-key",
    fetchImpl: async () => fixtureResponse(responseFixture),
  });

  await assert.rejects(
    claude.scorePost({ subreddit: "smallbusiness", title: "fixture", body: "" }),
    (error) =>
      error instanceof ClaudeParseError &&
      !error.message.includes("buyer"),
  );
});

test("surfaces Claude API status while keeping the response body out of errors", async () => {
  const errorFixture = await fixture("claude_api_error.json");
  const claude = createClaudeClient({
    apiKey: "fixture-anthropic-key",
    fetchImpl: async () =>
      fixtureResponse(errorFixture.body, errorFixture.status),
  });

  await assert.rejects(
    claude.scorePost({ subreddit: "smallbusiness", title: "fixture", body: "" }),
    (error) =>
      error instanceof ClaudeApiError &&
      error.status === 503 &&
      !error.message.includes(errorFixture.body.error.message),
  );
});
