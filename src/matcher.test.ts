import test from "node:test";
import assert from "node:assert/strict";
import { matchesPostingAge, matchesTitle } from "./matcher.js";

const now = new Date("2026-11-04T12:00:00Z");

test("accepts ISO and Workday dates inside a 30-day window", () => {
  assert.equal(matchesPostingAge("2026-10-06T00:00:00Z", 30, true, now), true);
  assert.equal(matchesPostingAge("Posted Today", 30, true, now), true);
  assert.equal(matchesPostingAge("Posted Yesterday", 30, true, now), true);
  assert.equal(matchesPostingAge("Posted 30 Days Ago", 30, true, now), true);
});

test("rejects old or ambiguous 30-plus-day Workday listings", () => {
  assert.equal(matchesPostingAge("2026-10-04T00:00:00Z", 30, true, now), false);
  assert.equal(matchesPostingAge("Posted 31 Days Ago", 30, true, now), false);
  assert.equal(matchesPostingAge("Posted 30+ Days Ago", 30, true, now), false);
});

test("uses the configured fallback for missing or unparseable dates", () => {
  assert.equal(matchesPostingAge(undefined, 30, true, now), true);
  assert.equal(matchesPostingAge(undefined, 30, false, now), false);
  assert.equal(matchesPostingAge("date unavailable", 30, false, now), false);
});

test("does not let a longer target phrase match an unrelated generic title", () => {
  assert.equal(matchesTitle("Systems Engineer", ["Manufacturing Systems Engineer"]), false);
  assert.equal(matchesTitle("Data Engineer", ["Industrial Data Engineer"]), false);
  assert.equal(matchesTitle("Manufacturing Systems Engineer II", ["Manufacturing Systems Engineer"]), true);
});
