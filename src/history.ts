import fs from "fs";
import path from "path";
import type { Job } from "./sources/types.js";
import { writeFileAtomic } from "./utils.js";

export type JobRecord = Job & {
  /** When the job was first included in a delivered alert. Kept for compatibility. */
  sentAt: number;
  /** First time this record entered the durable history. */
  firstSeenAt: number;
  /** Most recent successful board check in which the job was present. */
  lastSeenAt: number;
  /** False means the source no longer listed the role; the record is never deleted. */
  active: boolean;
  /** When the role first transitioned from active to inactive. */
  inactiveAt?: number;
};

const HISTORY_FILE = path.join(process.cwd(), "job_history.json");

export function loadHistory(): JobRecord[] {
  if (!fs.existsSync(HISTORY_FILE)) return [];
  try {
    const raw = fs.readFileSync(HISTORY_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((record: JobRecord) => ({
      ...record,
      firstSeenAt: typeof record.firstSeenAt === "number" ? record.firstSeenAt : record.sentAt,
      lastSeenAt: typeof record.lastSeenAt === "number" ? record.lastSeenAt : record.sentAt,
      active: typeof record.active === "boolean" ? record.active : true,
    }));
  } catch {
    return [];
  }
}

export function appendToHistory(jobs: Job[], sentAt: number = Date.now()): void {
  const existing = loadHistory();
  const byKey = new Map(existing.map((record) => [record.stateKey, record]));

  for (const job of jobs) {
    const prior = byKey.get(job.stateKey);
    byKey.set(job.stateKey, prior
      ? {
          ...prior,
          ...job,
          sentAt: prior.sentAt,
          firstSeenAt: prior.firstSeenAt,
          lastSeenAt: sentAt,
          active: true,
          inactiveAt: undefined,
        }
      : {
          ...job,
          sentAt,
          firstSeenAt: sentAt,
          lastSeenAt: sentAt,
          active: true,
        });
  }

  writeFileAtomic(HISTORY_FILE, JSON.stringify([...byKey.values()], null, 2));
}

/**
 * Update listing activity without destroying historical evidence.
 * A later reappearance automatically clears inactiveAt and marks the record active again.
 */
export function syncHistoryActivity(activeKeys: Set<string>, checkedAt: number = Date.now(), canMarkInactive: (key: string) => boolean = () => true): {
  markedInactive: number;
  reactivated: number;
} {
  const records = loadHistory();
  const result = updateHistoryActivity(records, activeKeys, checkedAt, canMarkInactive);

  if (result.changed) {
    writeFileAtomic(HISTORY_FILE, JSON.stringify(result.records, null, 2));
  }
  return { markedInactive: result.markedInactive, reactivated: result.reactivated };
}

export function updateHistoryActivity(
  records: JobRecord[],
  activeKeys: Set<string>,
  checkedAt: number,
  canMarkInactive: (key: string) => boolean = () => true,
): { records: JobRecord[]; markedInactive: number; reactivated: number; changed: boolean } {
  let markedInactive = 0;
  let reactivated = 0;

  const updated = records.map((record) => {
    if (activeKeys.has(record.stateKey)) {
      if (!record.active) reactivated += 1;
      return {
        ...record,
        active: true,
        lastSeenAt: checkedAt,
        inactiveAt: undefined,
      };
    }

    if (record.active && canMarkInactive(record.stateKey)) {
      markedInactive += 1;
      return { ...record, active: false, inactiveAt: checkedAt };
    }
    return record;
  });

  return {
    records: updated,
    markedInactive,
    reactivated,
    changed: markedInactive > 0 || reactivated > 0 || updated.some((record) => activeKeys.has(record.stateKey)),
  };
}
