import type { Job } from "./types.js";
import { SourceFetchError, httpFailure } from "./errors.js";
import { parseSalaryText, parseQualifications, fetchWithRetry } from "../utils.js";

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  updated_at?: string;
  content?: string;
}

export async function fetchGreenhouse(slug: string): Promise<Job[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;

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

  let data: { jobs?: GreenhouseJob[] };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new SourceFetchError("Failed to parse JSON");
  }
  if (!data || !Array.isArray(data.jobs)) throw new SourceFetchError("Unexpected listing response shape");

  return (data.jobs ?? []).map((j) => {
    const { salary, salaryMin, salaryMax } = j.content
      ? parseSalaryText(j.content)
      : {};
    const qualifications = parseQualifications(j.content ?? "");
    return {
      id: String(j.id),
      stateKey: `greenhouse-${slug}-${j.id}`,
      title: j.title,
      company: slug,
      url: j.absolute_url,
      source: "Greenhouse",
      location: j.location?.name,
      postedAt: j.updated_at,
      salary,
      salaryMin,
      salaryMax,
      qualifications,
    };
  });
}
