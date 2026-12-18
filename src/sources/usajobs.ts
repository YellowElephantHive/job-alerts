import type { Job } from "./types.js";
import { fetchWithRetry, formatSalaryRange, parseQualifications } from "../utils.js";
import { SourceFetchError, httpFailure } from "./errors.js";

interface USAJobsConfig {
  apiKey: string;
  userAgent: string;
}

interface USAJobsPosition {
  PositionID: string;
  PositionTitle: string;
  OrganizationName: string;
  PositionURI: string;
  PositionLocation?: Array<{ LocationName?: string }>;
  PublicationStartDate?: string;
  SalaryMin?: string;
  SalaryMax?: string;
  QualificationSummary?: string;
  UserArea?: { Details?: { Requirements?: string; Education?: string } };
}

function parseSalaryStr(s: string): number | undefined {
  const n = parseFloat(s.replace(/[$,]/g, ""));
  return isFinite(n) ? n : undefined;
}

export async function fetchUSAJobs(
  jobTitles: string[],
  config: USAJobsConfig
): Promise<Job[]> {
  const seen = new Set<string>();
  const jobs: Job[] = [];
  const failures: string[] = [];

  for (const title of jobTitles) {
    const url = new URL("https://data.usajobs.gov/api/search");
    url.searchParams.set("Keyword", title);
    url.searchParams.set("ResultsPerPage", "50");

    let res: Response;
    try {
      res = await fetchWithRetry(url.toString(), {
        headers: {
          Host: "data.usajobs.gov",
          "Authorization-Key": config.apiKey,
          "User-Agent": config.userAgent,
        },
      });
    } catch (err) {
      failures.push(`Network error for "${title}"`);
      continue;
    }

    if (!res.ok) {
      failures.push(httpFailure(res.status));
      await res.body?.cancel();
      continue;
    }

    let data: { SearchResult?: { SearchResultCountAll?: number; SearchResultItems?: Array<{ MatchedObjectDescriptor: USAJobsPosition }> } };
    try {
      data = (await res.json()) as typeof data;
    } catch {
      failures.push(`Failed to parse JSON for "${title}"`);
      continue;
    }

    const items = data?.SearchResult?.SearchResultItems;
    if (!Array.isArray(items)) {
      failures.push(`Unexpected response for "${title}"`);
      continue;
    }
    if (data.SearchResult?.SearchResultCountAll === undefined || Number(data.SearchResult.SearchResultCountAll) > items.length) {
      failures.push(`Results may be capped for "${title}"`);
    }

    for (const item of items) {
      const pos = item.MatchedObjectDescriptor;
      if (!pos?.PositionID || seen.has(pos.PositionID)) continue;
      seen.add(pos.PositionID);

      const salaryMin = pos.SalaryMin ? parseSalaryStr(pos.SalaryMin) : undefined;
      const salaryMax = pos.SalaryMax ? parseSalaryStr(pos.SalaryMax) : undefined;

      const salary = formatSalaryRange(salaryMin ?? null, salaryMax ?? null);

      const qualText = [
        pos.QualificationSummary,
        pos.UserArea?.Details?.Requirements,
        pos.UserArea?.Details?.Education,
      ].filter(Boolean).join(" ");
      jobs.push({
        id: pos.PositionID,
        stateKey: `usajobs-${pos.PositionID}`,
        title: pos.PositionTitle,
        company: pos.OrganizationName ?? "U.S. Government",
        url: pos.PositionURI,
        source: "USAJobs",
        location: pos.PositionLocation?.[0]?.LocationName,
        postedAt: pos.PublicationStartDate,
        salary,
        salaryMin,
        salaryMax,
        qualifications: qualText ? parseQualifications(qualText) : undefined,
      });
    }
  }

  if (failures.length) throw new SourceFetchError(`${failures.length} incomplete queries; ${failures[0]}`, jobs);
  return jobs;
}
