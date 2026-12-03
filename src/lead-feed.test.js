import assert from "node:assert/strict";
import test from "node:test";
import {
  countLeadStatuses,
  filterLeads,
  paginateLeads,
} from "./lead-feed.js";

const leads = [
  {
    post_id: "one",
    subreddit: "smallbusiness",
    service: "sales_retention",
    region: "US",
    intent_score: 8,
    status: "new",
    created_utc: "2026-12-03T10:00:00.000Z",
  },
  {
    post_id: "two",
    subreddit: "automation",
    service: "custom_automation",
    region: "CA",
    intent_score: 7,
    status: "replied",
    created_utc: "2026-12-02T10:00:00.000Z",
  },
  {
    post_id: "three",
    subreddit: "smallbusiness",
    service: "sales_retention",
    region: "AU",
    intent_score: 4,
    status: "won",
    created_utc: "2026-12-01T10:00:00.000Z",
  },
  {
    post_id: "four",
    subreddit: "founders",
    service: "voice_calling",
    region: "UK",
    intent_score: 9,
    status: "ignored",
    created_utc: "2026-11-30T10:00:00.000Z",
  },
  {
    post_id: "five",
    subreddit: "operations",
    service: "operations_reporting",
    region: "unknown",
    intent_score: 5,
    status: "new",
    created_utc: "2026-11-29T10:00:00.000Z",
  },
];

test("combines service, region, status, minimum intent, and subreddit filters", () => {
  const result = filterLeads(leads, {
    service: "SALES_RETENTION",
    region: "us",
    status: "new",
    minIntent: "7",
    subreddit: "SmallBusiness",
  });

  assert.deepEqual(result.map((lead) => lead.post_id), ["one"]);
});

test("combines filters that match no leads and recognizes an unknown region", () => {
  assert.deepEqual(
    filterLeads(leads, {
      service: "sales_retention",
      region: "unknown",
      status: "new",
      minIntent: 5,
    }),
    [],
  );
  assert.deepEqual(
    filterLeads(leads, { region: "unknown" }).map((lead) => lead.post_id),
    ["five"],
  );
});

test("sorts filtered leads newest first without mutating the source array", () => {
  const source = [...leads].reverse();
  const result = filterLeads(source, { subreddit: "smallbusiness" });

  assert.deepEqual(result.map((lead) => lead.post_id), ["one", "three"]);
  assert.equal(source[0].post_id, "five");
});

test("paginates results and clamps a page that is past the end", () => {
  const firstPage = paginateLeads(leads, 1, 2);
  const lastPage = paginateLeads(leads, 99, 2);

  assert.deepEqual(firstPage.items.map((lead) => lead.post_id), ["one", "two"]);
  assert.equal(firstPage.pageCount, 3);
  assert.deepEqual(lastPage.items.map((lead) => lead.post_id), ["five"]);
  assert.equal(lastPage.page, 3);
});

test("summarizes total leads by workflow status", () => {
  assert.deepEqual(countLeadStatuses(leads), {
    total: 5,
    new: 2,
    replied: 1,
    won: 1,
    ignored: 1,
  });
});
