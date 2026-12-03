import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AlertDeliveryError, createAlertClient } from "./alert.js";

async function fixture(name) {
  const contents = await readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
  return JSON.parse(contents);
}

test("posts a compact lead payload to an injectable HTTPS webhook", async () => {
  const responseFixture = await fixture("alert_success.json");
  let request;
  const client = createAlertClient({
    webhookUrl: "https://hooks.example.test/lead-alert",
    fetchImpl: async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify(responseFixture), { status: 200 });
    },
  });

  await client.sendLead({
    post_id: "alert-high",
    subreddit: "smallbusiness",
    title: "Need automation help",
    url: "https://www.reddit.com/r/smallbusiness/comments/alert-high/",
    service: "custom_automation",
    region: "US",
    intent_score: 8,
    reason: "The business needs workflow automation.",
  });

  const payload = JSON.parse(request.init.body);
  assert.equal(request.url, "https://hooks.example.test/lead-alert");
  assert.equal(request.init.method, "POST");
  assert.equal(payload.lead.post_id, "alert-high");
  assert.equal(payload.lead.intent_score, 8);
  assert.match(payload.text, /8\/10/);
});

test("does not include webhook response bodies in delivery errors", async () => {
  const errorFixture = await fixture("alert_api_error.json");
  const client = createAlertClient({
    webhookUrl: "https://hooks.example.test/lead-alert",
    fetchImpl: async () =>
      new Response(JSON.stringify(errorFixture), { status: 503 }),
  });

  await assert.rejects(
    client.sendLead({ intent_score: 9, title: "Fixture", url: "https://reddit.com/" }),
    (error) =>
      error instanceof AlertDeliveryError &&
      error.status === 503 &&
      !error.message.includes(errorFixture.message),
  );
});

test("does not include webhook URLs in network failure errors", async () => {
  const client = createAlertClient({
    webhookUrl: "https://hooks.example.test/private-token",
    fetchImpl: async () => {
      throw new Error("failed to connect to https://hooks.example.test/private-token");
    },
  });

  await assert.rejects(
    client.sendLead({ intent_score: 9, title: "Fixture", url: "https://reddit.com/" }),
    (error) =>
      error.message === "Alert request failed before receiving a response." &&
      !error.message.includes("private-token"),
  );
});

test("rejects insecure or credential-bearing webhook URLs", () => {
  assert.throws(
    () => createAlertClient({ webhookUrl: "http://hooks.example.test/" }),
    /HTTPS URL/,
  );
  assert.throws(
    () =>
      createAlertClient({
        webhookUrl: "https://user:password@hooks.example.test/",
      }),
    /HTTPS URL/,
  );
});
