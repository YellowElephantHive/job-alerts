import type { Job } from "./types.js";

/** A failed/incomplete listing is not an empty, successful board snapshot. */
export class SourceFetchError extends Error {
  constructor(message: string, public readonly partialJobs: Job[] = []) {
    super(message);
    this.name = "SourceFetchError";
  }
}

export function httpFailure(status: number): string {
  if (status === 521) return "HTTP 521 — origin refused Cloudflare connection; source unavailable";
  return `HTTP ${status}`;
}
