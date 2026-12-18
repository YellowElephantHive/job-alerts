import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const config = {
  jobTitles: ["Engineer"], intervalMinutes: 30, stateRetentionDays: 1,
  email: { to: "unused@example.test", from: "unused@example.test", smtp: { host: "unused.example.test", port: 465, user: "unused", pass: "unused" } },
  companies: [
    { source: "workday", company: "broken", careerSite: "External", subdomain: "wd5", searchTexts: ["MES", "IT"] },
    { source: "greenhouse", slug: "healthy" },
  ],
};

function fixture(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "job-alert-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(config));
  fs.writeFileSync(path.join(dir, "boards.json"), "[]");
  return dir;
}

function run(dir: string, allFailed: boolean) {
  // Child process isolates real application execution; all HTTP and email are mocked.
  const preload = `
    import { createRequire } from "node:module";
    const require = createRequire(${JSON.stringify(path.join(root, "package.json"))});
    require("nodemailer").createTransport = () => ({ sendMail: async () => { console.log("TEST_EMAIL_SENT"); return {}; } });
    globalThis.fetch = async (url) => {
      if (${allFailed} || String(url).includes("myworkdayjobs")) return new Response("", {status: 521});
      return new Response(JSON.stringify({jobs: [{id: 1, title: "Software Engineer", absolute_url: "https://example.test/job/1"}]}), {headers:{"Content-Type":"application/json"}});
    };
  `;
  const result = spawnSync(process.execPath, [
    "--import", path.join(root, "node_modules/tsx/dist/loader.mjs"),
    "--import", `data:text/javascript,${encodeURIComponent(preload)}`,
    path.join(root, "src/index.ts"), "--once",
  ], { cwd: dir, encoding: "utf8", timeout: 15000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout + result.stderr;
}

test("partial check preserves failed-source history and deduplication across real state writes", t => {
  const dir = fixture(t);
  const key = "workday-broken-old";
  const healthy = "greenhouse-healthy-1";
  fs.writeFileSync(path.join(dir, "seen_jobs.json"), JSON.stringify({ seen: { [key]: 1, [healthy]: Date.now() }, activeKeys: [key, healthy], lastCheckAt: 123 }));
  fs.writeFileSync(path.join(dir, "job_history.json"), JSON.stringify([{ stateKey: key, active: true, sentAt: 1, firstSeenAt: 1, lastSeenAt: 1 }]));
  const output = run(dir, false);
  assert.match(output, /coverage incomplete/);
  assert.doesNotMatch(output, /TEST_EMAIL_SENT|Nothing new/);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, "seen_jobs.json"), "utf8"));
  assert.equal(saved.seen[key], 1);
  assert.equal(saved.lastCheckAt, 123);
  assert.ok(saved.activeKeys.includes(key));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "job_history.json"), "utf8"))[0].active, true);
});

test("total outage leaves state/history untouched and does not seed a new installation", t => {
  const dir = fixture(t);
  const output = run(dir, true);
  assert.match(output, /state unchanged/);
  assert.equal(fs.existsSync(path.join(dir, "seen_jobs.json")), false);
  assert.equal(fs.existsSync(path.join(dir, "job_history.json")), false);
  assert.doesNotMatch(output, /TEST_EMAIL_SENT/);
});

test("partial check still notifies new jobs from healthy sources and then deduplicates", t => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, "seen_jobs.json"), JSON.stringify({ seen: {}, activeKeys: [], lastCheckAt: 123 }));
  assert.match(run(dir, false), /TEST_EMAIL_SENT/);
  const history = JSON.parse(fs.readFileSync(path.join(dir, "job_history.json"), "utf8"));
  assert.equal(history.length, 1);
  assert.equal(history[0].stateKey, "greenhouse-healthy-1");
  assert.doesNotMatch(run(dir, false), /TEST_EMAIL_SENT/);
});
