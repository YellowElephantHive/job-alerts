export function matchesSalary(
  salaryMin: number | undefined,
  salaryMax: number | undefined,
  configMin: number | undefined,
  configMax: number | undefined,
  sendIfNoSalary: boolean
): boolean {
  const hasNumeric = salaryMin !== undefined || salaryMax !== undefined;
  if (!hasNumeric) return sendIfNoSalary;
  if (configMin !== undefined && (salaryMax ?? salaryMin!) < configMin) return false;
  if (configMax !== undefined && (salaryMin ?? salaryMax!) > configMax) return false;
  return true;
}

const US_ALIASES = new Set(["united states", "united states of america", "usa", "us"]);

const US_STATE_NAMES = new Set([
  "alabama", "alaska", "arizona", "arkansas", "california",
  "colorado", "connecticut", "delaware", "florida", "georgia",
  "hawaii", "idaho", "illinois", "indiana", "iowa",
  "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri",
  "montana", "nebraska", "nevada", "new hampshire", "new jersey",
  "new mexico", "new york", "north carolina", "north dakota", "ohio",
  "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina",
  "south dakota", "tennessee", "texas", "utah", "vermont",
  "virginia", "washington", "west virginia", "wisconsin", "wyoming",
  "district of columbia",
]);

// Comma-prefixed so ", CA" matches "San Francisco, CA" but not "Canada" or "Caracas".
// Word-boundary check prevents ", in" from matching ", india" etc.
const US_STATE_PATTERNS = [
  "al", "ak", "az", "ar", "ca", "co", "ct", "de", "fl", "ga",
  "hi", "id", "il", "in", "ia", "ks", "ky", "la", "me", "md",
  "ma", "mi", "mn", "ms", "mo", "mt", "ne", "nv", "nh", "nj",
  "nm", "ny", "nc", "nd", "oh", "ok", "or", "pa", "ri", "sc",
  "sd", "tn", "tx", "ut", "vt", "va", "wa", "wv", "wi", "wy", "dc",
].map((s) => `, ${s}`);

function matchesUsEntry(loc: string): boolean {
  if (US_ALIASES.has(loc)) return true;
  // Full state name anywhere in the location string (e.g. "San Francisco, California")
  for (const name of US_STATE_NAMES) {
    if (loc.includes(name)) return true;
  }
  // Two-letter abbreviation with word-boundary guard (e.g. "Austin, TX" but not "Toronto, Canada")
  return US_STATE_PATTERNS.some((p) => {
    const idx = loc.indexOf(p);
    if (idx === -1) return false;
    const next = loc[idx + p.length];
    return next === undefined || !/[a-z]/.test(next);
  });
}

export function matchesLocation(
  location: string | undefined,
  locations: string[] | undefined,
  sendIfNoLocation: boolean
): boolean {
  if (!locations || locations.length === 0) return true;
  if (!location) return sendIfNoLocation;
  const loc = location.toLowerCase();
  return locations.some((l) => {
    const entry = l.toLowerCase();
    return US_ALIASES.has(entry) ? matchesUsEntry(loc) : loc.includes(entry);
  });
}

/**
 * Keep a listing only when its reported posting age is inside the configured
 * window. ISO timestamps and Workday's relative labels are both supported.
 * Unknown or missing dates follow sendIfNoPostedAt so sources that do not
 * expose a reliable date are not silently discarded.
 */
export function matchesPostingAge(
  postedAt: string | undefined,
  maxAgeDays: number | undefined,
  sendIfNoPostedAt: boolean,
  now: Date = new Date(),
): boolean {
  if (maxAgeDays === undefined) return true;
  if (!postedAt?.trim()) return sendIfNoPostedAt;

  const label = postedAt.trim().toLowerCase();
  if (/^posted\s+(today|\d+\s+(?:minute|minutes|hour|hours)\s+ago)$/.test(label)) return true;
  if (label === "posted yesterday") return maxAgeDays >= 1;

  const relativeDays = label.match(/^posted\s+(\d+)(\+?)\s+days?\s+ago$/);
  if (relativeDays) {
    const days = Number(relativeDays[1]);
    if (relativeDays[2] === "+") return days < maxAgeDays;
    return days <= maxAgeDays;
  }

  const parsed = Date.parse(postedAt);
  if (!Number.isFinite(parsed)) return sendIfNoPostedAt;
  const ageMs = now.getTime() - parsed;
  if (ageMs < 0) return true;
  return ageMs <= maxAgeDays * 86_400_000;
}

/**
 * Returns true if jobTitle matches any of the target keywords.
 *
 * Matching rule (case-insensitive): the job title must contain the complete
 * target phrase. This deliberately avoids matching generic titles such as
 * "Systems Engineer" merely because a target is "Manufacturing Systems Engineer".
 *
 * Examples with target "Software Engineer":
 *   "Senior Software Engineer"   → true  (title contains keyword)
 *   "Software Engineer II"       → true  (title contains keyword)
 *   "Engineer"                   → false (too broad)
 *   "Product Manager"            → false
 */
export function matchesTitle(jobTitle: string, targets: string[], excludeWords?: string[]): boolean {
  const normalizedJob = jobTitle.toLowerCase();

  if (excludeWords?.length) {
    for (const word of excludeWords) {
      if (normalizedJob.includes(word.toLowerCase())) return false;
    }
  }

  for (const target of targets) {
    const normalizedTarget = target.toLowerCase();
    if (normalizedJob.includes(normalizedTarget)) {
      return true;
    }
  }

  return false;
}
