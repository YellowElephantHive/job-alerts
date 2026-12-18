import assert from "node:assert/strict";
import test from "node:test";
import type { JobRecord } from "./history.js";
import { updateHistoryActivity } from "./history.js";

function record(stateKey: string, active = true): JobRecord {
  return {
    stateKey,
    id: stateKey,
    title: "ML Engineer",
    company: "Example",
    location: "Boston, MA",
    url: `https://example.com/${stateKey}`,
    source: "example",
    sentAt: 10,
    firstSeenAt: 10,
    lastSeenAt: 10,
    active,
    ...(active ? {} : { inactiveAt: 20 }),
  };
}

test("marks absent jobs inactive without deleting them", () => {
  const result = updateHistoryActivity([record("present"), record("missing")], new Set(["present"]), 30);
  assert.equal(result.records.length, 2);
  assert.equal(result.markedInactive, 1);
  assert.equal(result.records.find((item) => item.stateKey === "missing")?.active, false);
  assert.equal(result.records.find((item) => item.stateKey === "missing")?.inactiveAt, 30);
});

test("reactivates a preserved record when the source lists it again", () => {
  const result = updateHistoryActivity([record("returning", false)], new Set(["returning"]), 40);
  assert.equal(result.reactivated, 1);
  assert.equal(result.records[0].active, true);
  assert.equal(result.records[0].inactiveAt, undefined);
  assert.equal(result.records[0].lastSeenAt, 40);
});
