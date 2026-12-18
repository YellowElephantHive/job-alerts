import assert from "node:assert/strict";
import test from "node:test";
import { fetchWorkday } from "./sources/workday.js";
import { SourceFetchError } from "./sources/errors.js";
import { fetchAllJobsWithReport } from "./sources/index.js";
import type { Config } from "./config.js";
import { snapshotCoverage, noNewMatchesMessage } from "./coverage.js";
import { updateHistoryActivity, type JobRecord } from "./history.js";
import { decodeHtmlEntities, formatSalaryRange } from "./utils.js";

const board = { company: "example", careerSite: "External", subdomain: "wd5", searchTexts: ["MES", "automation", "software", "systems", "IT"] };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });

test("521 stops all five queries after one request and emits one source warning", async t => {
  let requests = 0;
  const warnings: string[] = [];
  t.mock.method(globalThis, "fetch", async () => { requests++; return new Response("error code: 521", { status: 521 }); });
  t.mock.method(console, "warn", (text: string) => warnings.push(text));
  t.mock.method(console, "log", () => {});
  const report = await fetchAllJobsWithReport({ companies: [{ source: "workday", ...board }] } as Config);
  assert.equal(requests, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /521.*remaining queries/);
  assert.equal(report.complete, false);
  assert.equal(report.sources[0].status, "failed");
});

test("a later page failure retains earlier jobs and does not continue other queries", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => ++requests === 1
    ? json({ total: 40, jobPostings: [{ title: "MES Engineer", externalPath: "/job/123", postedOn: "Posted 30+ Days Ago" }] })
    : new Response("", { status: 521 }));
  await assert.rejects(() => fetchWorkday(board), (err: unknown) => {
    assert.ok(err instanceof SourceFetchError);
    assert.equal(err.partialJobs.length, 1);
    assert.equal(err.partialJobs[0].stateKey, "workday-example-123");
    assert.equal(err.partialJobs[0].postedAt, "Posted 30+ Days Ago");
    return true;
  });
  assert.equal(requests, 2);
});

test("healthy focused queries run and deduplicate the same posting", async t => {
  const queries: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: unknown, options: RequestInit) => {
    queries.push(JSON.parse(String(options.body)).searchText);
    return json({ total: 1, jobPostings: [{ title: "MES Engineer", externalPath: "/job/123" }] });
  });
  const jobs = await fetchWorkday(board);
  assert.deepEqual(queries, board.searchTexts);
  assert.equal(jobs.length, 1);
});

test("empty healthy Workday is complete but invalid JSON and page caps are incomplete", async t => {
  const stub = t.mock.method(globalThis, "fetch", async () => json({ total: 0, jobPostings: [] }));
  assert.deepEqual(await fetchWorkday({ ...board, searchTexts: [] }), []);
  stub.mock.mockImplementation(async () => json({ error: "maintenance" }));
  await assert.rejects(() => fetchWorkday(board), /Unexpected listing/);
  let requests = 0;
  stub.mock.mockImplementation(async () => {
    requests++;
    return json({ total: 201, jobPostings: Array.from({ length: 20 }, (_, i) => ({ title: "Engineer", externalPath: `/job/${requests}-${i}` })) });
  });
  await assert.rejects(() => fetchWorkday({ ...board, searchTexts: [] }), (err: unknown) => {
    assert.ok(err instanceof SourceFetchError);
    assert.match(err.message, /capped/);
    assert.equal(err.partialJobs.length, 200);
    return true;
  });
  assert.equal(requests, 10);
});

test("mixed sources preserve unavailable history and active keys, while healthy empty sources can close jobs", async t => {
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("myworkdayjobs")) return new Response("", { status: 521 });
    if (url.includes("lever")) return new Response("", { status: 404 });
    return json({ jobs: [] });
  });
  const report = await fetchAllJobsWithReport({ companies: [
    { source: "workday", ...board }, { source: "greenhouse", slug: "healthy" }, { source: "lever", slug: "missing" },
  ] } as Config);
  assert.deepEqual(report.sources.map(s => s.status), ["failed", "ok", "failed"]);
  const keys = ["workday-example-1", "greenhouse-healthy-2", "lever-missing-3", "ashby-no-longer-configured-4"];
  const coverage = snapshotCoverage(report, keys);
  const records = keys.map(stateKey => ({ stateKey, active: true, lastSeenAt: 10 } as JobRecord));
  const updated = updateHistoryActivity(records, coverage.activeNow, 100, coverage.canMarkInactive);
  assert.equal(updated.markedInactive, 1);
  assert.equal(updated.records[0].active, true);
  assert.equal(updated.records[0].lastSeenAt, 10);
  assert.equal(updated.records[1].active, false);
  assert.deepEqual([...coverage.activeKeys], [keys[0], keys[2], keys[3]]);
  assert.match(noNewMatchesMessage(report.complete), /coverage incomplete/);
});

test("upstream title decoding handles unicode safely and salary helper preserves upper bounds", () => {
  assert.equal(decodeHtmlEntities("R&amp;D &#x1F916; &#39;MES&#39;"), "R&D 🤖 'MES'");
  assert.equal(decodeHtmlEntities("&#99999999; &amp;lt;"), "&#99999999; &lt;");
  assert.equal(formatSalaryRange(null, 150000), "up to $150K/yr");
});
