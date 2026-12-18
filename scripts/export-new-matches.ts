import fs from "node:fs";
import { loadConfig } from "../src/config.js";
import { fetchAllJobsWithReport } from "../src/sources/index.js";
import { enrichWorkdayQualifications } from "../src/sources/workday.js";
import { matchesTitle, matchesSalary, matchesLocation, matchesPostingAge } from "../src/matcher.js";
import { loadState } from "../src/state.js";

async function main(): Promise<void> {
  const outputPath = process.argv[2];
  if (!outputPath) throw new Error("Usage: export-new-matches.ts <output.json>");

  const config = loadConfig();
  const { seen, lastCheckAt } = loadState();
  const report = await fetchAllJobsWithReport(config);
  const allJobs = report.jobs;
  const matches = allJobs.filter((job) =>
    matchesTitle(job.title, config.jobTitles, config.excludeTitleWords)
    && matchesSalary(job.salaryMin, job.salaryMax, config.minSalary, config.maxSalary, config.sendIfNoSalary)
    && matchesLocation(job.location, config.locations, config.sendIfNoLocation)
    && matchesPostingAge(job.postedAt, config.maxPostingAgeDays, config.sendIfNoPostedAt)
  );
  const rawNew = matches.filter((job) => !seen[job.stateKey]);
  const newMatches = await enrichWorkdayQualifications(rawNew);

  fs.writeFileSync(outputPath, JSON.stringify({
    exportedAt: Date.now(),
    lastCheckAt,
    fetchedCount: allJobs.length,
    coverageComplete: report.complete,
    sources: report.sources,
    matchedCount: matches.length,
    newMatches,
  }, null, 2));
  console.log(JSON.stringify({
    exportedAt: new Date().toISOString(),
    lastCheckAt: lastCheckAt ? new Date(lastCheckAt).toISOString() : null,
    fetchedCount: allJobs.length,
    matchedCount: matches.length,
    newMatchCount: newMatches.length,
    outputPath,
  }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
