import type { Job } from "./types.js";
import { fetchWithRetry, formatSalaryRange, parseQualifications } from "../utils.js";
import { SourceFetchError, httpFailure } from "./errors.js";

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  categories?: { location?: string };
  createdAt?: number;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
  description?: string;
}

function toAnnual(value: number, interval: string): number {
  const i = interval.toLowerCase();
  if (i === "hourly") return value * 2080;
  if (i === "weekly") return value * 52;
  if (i === "monthly") return value * 12;
  return value; // yearly, per-year-salary, or unrecognized → assume annual
}

export async function fetchLever(slug: string): Promise<Job[]> {
  const url = `https://api.lever.co/v0/postings/${slug}?mode=json`;

  let res: Response;
  try {
    res = await fetchWithRetry(url, {});
  } catch (err) {
    throw err;
  }

  if (!res.ok) {
    await res.body?.cancel();
    throw new SourceFetchError(httpFailure(res.status));
  }

  let data: LeverPosting[];
  try {
    data = (await res.json()) as LeverPosting[];
  } catch {
    throw new SourceFetchError("Failed to parse JSON");
  }

  if (!Array.isArray(data)) {
    throw new SourceFetchError("Unexpected response shape");
  }

  return data.map((p) => {
    const sr = p.salaryRange;
    const interval = sr?.interval ?? "yearly";
    const salaryMin = sr?.min != null ? toAnnual(sr.min, interval) : undefined;
    const salaryMax = sr?.max != null ? toAnnual(sr.max, interval) : undefined;

    const salary = formatSalaryRange(salaryMin ?? null, salaryMax ?? null);

    return {
      id: p.id,
      stateKey: `lever-${slug}-${p.id}`,
      title: p.text,
      company: slug,
      url: p.hostedUrl,
      source: "Lever",
      location: p.categories?.location,
      postedAt: p.createdAt ? new Date(p.createdAt).toISOString() : undefined,
      salary,
      salaryMin,
      salaryMax,
      qualifications: parseQualifications(p.description ?? ""),
    };
  });
}
