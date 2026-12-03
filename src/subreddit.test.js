import assert from "node:assert/strict";
import test from "node:test";
import { addSubredditToList, parseSubredditInput } from "./subreddit.js";

test("parses subreddit shorthand and normalizes case", () => {
  assert.equal(parseSubredditInput("r/SmallBusiness"), "smallbusiness");
  assert.equal(parseSubredditInput(" R/Automation/ "), "automation");
});

test("parses Reddit URLs with optional trailing slash and query string", () => {
  assert.equal(
    parseSubredditInput("https://www.reddit.com/r/SmallBusiness/?source=tracker"),
    "smallbusiness",
  );
  assert.equal(
    parseSubredditInput("https://reddit.com/r/Automation"),
    "automation",
  );
});

test("rejects malformed names and non-Reddit URLs", () => {
  for (const value of [
    "smallbusiness",
    "r/a",
    "r/name-with-hyphen",
    "https://example.com/r/smallbusiness",
    "https://reddit.com/r/smallbusiness/comments/123",
  ]) {
    assert.throws(() => parseSubredditInput(value), { code: "invalid" });
  }
});

test("accepts the fifteenth subreddit and rejects the sixteenth", () => {
  const fourteen = Array.from({ length: 14 }, (_, index) => ({
    name: `subreddit${index}`,
  }));
  const fifteen = addSubredditToList(fourteen, "r/fifteenth");

  assert.equal(fifteen.length, 15);
  assert.throws(() => addSubredditToList(fifteen, "r/sixteenth"), {
    code: "limit",
  });
});

test("rejects duplicates without changing the existing list", () => {
  const existing = [{ name: "smallbusiness" }];

  assert.throws(() => addSubredditToList(existing, "r/SmallBusiness"), {
    code: "duplicate",
  });
  assert.equal(existing.length, 1);
});
