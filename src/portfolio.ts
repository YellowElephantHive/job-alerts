export interface PortfolioCandidate {
  id: string;
  company: string;
  title: string;
  score: number;
  roleFamily?: string;
  actionable?: boolean;
}

export interface PortfolioOptions {
  topN?: number;
  maxPerCompany?: number;
  minDistinctCompanies?: number;
  minDistinctRoleFamilies?: number;
}

export interface PortfolioSelection<T extends PortfolioCandidate> {
  candidate: T;
  portfolioRank: number;
  constraintMode: "diversity" | "company-relaxed";
}

export function normalizeCompanyFamily(company: string): string {
  return company
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/\b(incorporated|inc|corporation|corp|company|co|llc|ltd)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function inferRoleFamily(title: string): string {
  const value = title.toLowerCase();
  if (/radar|slam|perception|robot|autonom|sensor|computer vision|image/.test(value)) return "physical-ai-perception";
  if (/machine learning|\bml\b|artificial intelligence|\bai\b|deep learning|data scien|applied scient/.test(value)) return "ml-ai";
  if (/data analyst|analytics|business intelligence|\bbi\b/.test(value)) return "data-analytics";
  if (/software|backend|platform|infrastructure|systems|developer|embedded/.test(value)) return "software-systems";
  return "other";
}

/**
 * Builds a diversified application portfolio without changing raw fit scores.
 * Constraints are soft: role-family diversity is relaxed first, then the
 * company cap, so the queue can still be filled when the candidate pool is thin.
 */
export function selectDiversePortfolio<T extends PortfolioCandidate>(
  candidates: T[],
  options: PortfolioOptions = {},
): PortfolioSelection<T>[] {
  const topN = Math.max(1, options.topN ?? 10);
  const maxPerCompany = Math.max(1, options.maxPerCompany ?? 2);
  const minDistinctCompanies = Math.min(topN, Math.max(1, options.minDistinctCompanies ?? 7));
  const minDistinctRoleFamilies = Math.min(topN, Math.max(1, options.minDistinctRoleFamilies ?? 3));
  const eligible = candidates
    .filter((candidate) => candidate.actionable !== false)
    .map((candidate, inputIndex) => ({
      candidate,
      inputIndex,
      companyFamily: normalizeCompanyFamily(candidate.company),
      roleFamily: candidate.roleFamily ?? inferRoleFamily(candidate.title),
    }))
    .sort((a, b) => b.candidate.score - a.candidate.score || a.inputIndex - b.inputIndex);

  const selected: Array<typeof eligible[number] & { mode: PortfolioSelection<T>["constraintMode"] }> = [];
  const selectedIds = new Set<string>();
  const companyCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();

  const add = (item: typeof eligible[number], mode: PortfolioSelection<T>["constraintMode"]): void => {
    selected.push({ ...item, mode });
    selectedIds.add(item.candidate.id);
    companyCounts.set(item.companyFamily, (companyCounts.get(item.companyFamily) ?? 0) + 1);
    roleCounts.set(item.roleFamily, (roleCounts.get(item.roleFamily) ?? 0) + 1);
  };

  // First reserve one slot for the strongest candidate from distinct companies.
  for (const item of eligible) {
    if (selected.length >= Math.min(topN, minDistinctCompanies)) break;
    if (companyCounts.has(item.companyFamily)) continue;
    add(item, "diversity");
  }

  // Then ensure the portfolio covers multiple kinds of work when the pool allows it.
  for (const item of eligible) {
    if (selected.length >= topN || roleCounts.size >= minDistinctRoleFamilies) break;
    if (selectedIds.has(item.candidate.id) || roleCounts.has(item.roleFamily)) continue;
    if ((companyCounts.get(item.companyFamily) ?? 0) >= maxPerCompany) continue;
    add(item, "diversity");
  }

  // Fill remaining slots by score under the company cap.
  for (const item of eligible) {
    if (selected.length >= topN) break;
    if (selectedIds.has(item.candidate.id)) continue;
    if ((companyCounts.get(item.companyFamily) ?? 0) >= maxPerCompany) continue;
    add(item, "diversity");
  }

  // A thin pool may require relaxing the company cap; make that exception visible.
  for (const item of eligible) {
    if (selected.length >= topN) break;
    if (selectedIds.has(item.candidate.id)) continue;
    add(item, "company-relaxed");
  }

  return selected.map((item, index) => ({
    candidate: item.candidate,
    portfolioRank: index + 1,
    constraintMode: item.mode,
  }));
}
