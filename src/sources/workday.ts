import type { Job } from "./types.js";
import { SourceFetchError, httpFailure } from "./errors.js";
import { fetchWithRetry, parseSalaryText, parseQualifications, allSettledConcurrent } from "../utils.js";

interface WorkdayCompanyConfig {
  company: string;
  careerSite: string;
  subdomain: string;
  baseUrl?: string;
  searchTexts?: string[];
}

interface WorkdayJobPosting {
  title: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}

export async function fetchWorkday(cfg: WorkdayCompanyConfig): Promise<Job[]> {
  const { company, careerSite, subdomain, baseUrl: cfgBaseUrl } = cfg;
  const baseUrl = cfgBaseUrl ?? `https://${company}.${subdomain}.myworkdayjobs.com`;
  const apiPath = `/wday/cxs/${company}/${careerSite}/jobs`;
  const url = baseUrl + apiPath;

  const PAGE_SIZE = 20;
  const MAX_PAGES = 10;
  const allPostings: WorkdayJobPosting[] = [];
  const searchTexts = cfg.searchTexts?.length ? cfg.searchTexts : [""];
  let failure: string | undefined;
  let truncated = false;

  queries: for (const searchText of searchTexts) {
    let offset = 0;
    let total = 0;
    do {
      let res: Response;
      try {
        res = await fetchWithRetry(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ limit: PAGE_SIZE, offset, searchText }),
        });
      } catch (err) {
        failure = `Network error: ${err instanceof Error ? err.message : String(err)}`;
        break queries;
      }

      if (!res.ok) {
        failure = httpFailure(res.status);
        await res.body?.cancel();
        break queries;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        failure = `Expected JSON but got "${contentType}"`;
        await res.body?.cancel();
        break queries;
      }

      let data: { total?: number; jobPostings?: WorkdayJobPosting[] };
      try {
        data = (await res.json()) as typeof data;
      } catch {
        failure = "Failed to parse JSON";
        break queries;
      }

      if (!data || !Array.isArray(data.jobPostings) || typeof data.total !== "number" || !Number.isFinite(data.total) || data.total < 0) {
        failure = "Unexpected listing response shape";
        break queries;
      }
      allPostings.push(...data.jobPostings);
      total = data.total;
      if (data.jobPostings.length === 0 && offset < total) {
        failure = "Empty page before reported total was reached";
        break queries;
      }
      offset += PAGE_SIZE;
    } while (offset < total && offset < PAGE_SIZE * MAX_PAGES);
    if (offset < total) truncated = true;
  }

  const uniquePostings = [...new Map(allPostings.map((posting) => [
    posting.externalPath ?? `${posting.title}|${posting.locationsText ?? ""}`,
    posting,
  ])).values()];

  const jobs: Job[] = uniquePostings.map((p, i) => {
    // Workday doesn't return a stable ID in the listing — use the path segment
    const rawPath = p.externalPath ?? "";
    const id = rawPath.split("/").pop() ?? String(i);
    const jobUrl = rawPath
      ? `${baseUrl}/en-US/${careerSite}${rawPath}`
      : `${baseUrl}/en-US/${careerSite}/job/${id}`;

    const bulletText = (p.bulletFields ?? []).join(" ");
    const { salary, salaryMin, salaryMax } = bulletText
      ? parseSalaryText(bulletText)
      : {};
    const qualifications = parseQualifications(bulletText);
    return {
      id,
      stateKey: `workday-${company}-${id}`,
      title: p.title ?? "(untitled)",
      company,
      url: jobUrl,
      source: "Workday",
      location: p.locationsText,
      postedAt: p.postedOn,
      salary,
      salaryMin,
      salaryMax,
      qualifications,
    };
  });
  if (failure) {
    throw new SourceFetchError(`${failure}; remaining queries for this board skipped`, jobs);
  }
  if (truncated) {
    throw new SourceFetchError("Pagination capped at 200 results per query; coverage incomplete", jobs);
  }
  return jobs;
}

async function fetchJobPageDescription(url: string): Promise<string | undefined> {
  let res: Response;
  try {
    res = await fetchWithRetry(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; job-alerts/1.0)" },
    }, { maxRetries: 1 });
  } catch {
    return undefined;
  }
  if (!res.ok) return undefined;

  let html: string;
  try {
    html = await res.text();
  } catch {
    return undefined;
  }

  // Extract description from JSON-LD JobPosting structured data
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const data = JSON.parse(match[1]) as Record<string, unknown>;
      if (data["@type"] === "JobPosting" && typeof data.description === "string") {
        return data.description;
      }
    } catch {
      // malformed JSON block, try next
    }
  }
  return undefined;
}

/**
 * For each Workday job in the list, fetches its detail page and overwrites
 * qualifications with data extracted from the full job description.
 * All other sources and any already-enriched jobs are passed through unchanged.
 */
export async function enrichWorkdayQualifications(jobs: Job[]): Promise<Job[]> {
  const workdayIndices = jobs
    .map((j, i) => (j.source === "Workday" ? i : -1))
    .filter((i) => i !== -1);

  if (workdayIndices.length === 0) return jobs;

  const tasks = workdayIndices.map((i) => () => fetchJobPageDescription(jobs[i].url));
  const results = await allSettledConcurrent(tasks, 3);

  const out = [...jobs];
  for (let t = 0; t < workdayIndices.length; t++) {
    const result = results[t];
    if (result.status === "fulfilled" && result.value) {
      const idx = workdayIndices[t];
      out[idx] = { ...out[idx], qualifications: parseQualifications(result.value) };
    }
  }
  return out;
}
