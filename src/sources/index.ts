import type { Config } from "../config.js";
import type { Job } from "./types.js";
import { fetchUSAJobs } from "./usajobs.js";
import { fetchGreenhouse } from "./greenhouse.js";
import { fetchLever } from "./lever.js";
import { fetchAshby } from "./ashby.js";
import { fetchWorkday } from "./workday.js";
import { fetchHackerNews } from "./hackernews.js";
import { allSettledConcurrent, decodeHtmlEntities } from "../utils.js";
import { SourceFetchError } from "./errors.js";

export type { Job };

const FETCH_CONCURRENCY = 10;

export interface SourceStatus {
  label: string;
  keyPrefix: string;
  status: "ok" | "partial" | "failed";
  count: number;
  error?: string;
}

export interface FetchReport {
  jobs: Job[];
  sources: SourceStatus[];
  complete: boolean;
}

export async function fetchAllJobsWithReport(config: Config): Promise<FetchReport> {
  const tasks: { label: string; keyPrefix: string; fn: () => Promise<Job[]> }[] = [];

  // USAJobs (if configured)
  if (config.usajobs?.apiKey) {
    tasks.push({ label: "usajobs", keyPrefix: "usajobs-", fn: () => fetchUSAJobs(config.jobTitles, config.usajobs!) });
  }

  // Hacker News (if configured)
  if (config.hackernews) {
    tasks.push({ label: "hackernews", keyPrefix: "hn-", fn: () => fetchHackerNews() });
  }

  // Per-company sources
  for (const company of config.companies ?? []) {
    switch (company.source) {
      case "greenhouse":
        tasks.push({ label: `greenhouse:${company.slug}`, keyPrefix: `greenhouse-${company.slug}-`, fn: () => fetchGreenhouse(company.slug) });
        break;
      case "lever":
        tasks.push({ label: `lever:${company.slug}`, keyPrefix: `lever-${company.slug}-`, fn: () => fetchLever(company.slug) });
        break;
      case "ashby":
        tasks.push({ label: `ashby:${company.slug}`, keyPrefix: `ashby-${company.slug}-`, fn: () => fetchAshby(company.slug) });
        break;
      case "workday":
        tasks.push({ label: `workday:${company.company}/${company.careerSite}`, keyPrefix: `workday-${company.company}-`, fn: () =>
          fetchWorkday({
            company: company.company,
            careerSite: company.careerSite,
            subdomain: company.subdomain,
            ...(company.baseUrl ? { baseUrl: company.baseUrl } : {}),
            ...(company.searchTexts ? { searchTexts: company.searchTexts } : {}),
          })
        });
        break;
      default:
        throw new Error(`Unknown source: ${(company as { source: string }).source}`);
    }
  }

  const results = await allSettledConcurrent(tasks.map(t => t.fn), FETCH_CONCURRENCY);
  const jobs: Job[] = [];
  const sources: SourceStatus[] = [];

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const { label, keyPrefix } = tasks[i];
    if (result.status === "fulfilled") {
      jobs.push(...result.value);
      sources.push({ label, keyPrefix, status: "ok", count: result.value.length });
      console.log(`[sources] ${label}: ${result.value.length} jobs`);
    } else {
      const partial = result.reason instanceof SourceFetchError ? result.reason.partialJobs : [];
      jobs.push(...partial);
      const error = result.reason instanceof Error ? result.reason.message : String(result.reason);
      const status = partial.length ? "partial" : "failed";
      sources.push({ label, keyPrefix, status, count: partial.length, error });
      console.warn(`[sources] ${label}: ${status} (${partial.length} jobs) — ${error}`);
    }
  }

  const complete = sources.every(s => s.status === "ok");
  console.log(`[sources] ${complete ? "Complete" : "PARTIAL"} run: ${sources.filter(s => s.status === "ok").length}/${sources.length} sources complete; ${sources.filter(s => s.status === "partial").length} partial; ${sources.filter(s => s.status === "failed").length} failed.`);
  return { jobs: jobs.map(j => ({ ...j, title: decodeHtmlEntities(j.title) })), sources, complete };
}

/** Compatibility for callers that only consume postings. */
export async function fetchAllJobs(config: Config): Promise<Job[]> {
  return (await fetchAllJobsWithReport(config)).jobs;
}
