import type { FetchReport } from "./sources/index.js";

/** Only a complete board snapshot can establish that a previously listed job disappeared. */
export function snapshotCoverage(report: FetchReport, previousActiveKeys: string[]) {
  const canMarkInactive = (key: string): boolean => {
    const matching = report.sources.filter(source => key.startsWith(source.keyPrefix));
    return matching.length > 0 && matching.every(source => source.status === "ok");
  };
  const activeNow = new Set(report.jobs.map(job => job.stateKey));
  const activeKeys = new Set([
    ...previousActiveKeys.filter(key => !canMarkInactive(key)),
    ...activeNow,
  ]);
  return { activeNow, activeKeys, canMarkInactive };
}

export function noNewMatchesMessage(complete: boolean): string {
  return complete
    ? "[check] Nothing new — no email sent."
    : "[check] No new matches in retrieved listings; coverage incomplete. Failed/unscanned listings were not checked — no email sent.";
}
