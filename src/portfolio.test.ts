import assert from "node:assert/strict";
import test from "node:test";
import { normalizeCompanyFamily, selectDiversePortfolio } from "./portfolio.js";

test("normalizes obvious company-name variants", () => {
  assert.equal(normalizeCompanyFamily("The Home Depot, Inc."), "home depot");
  assert.equal(normalizeCompanyFamily("Home Depot LLC"), "home depot");
});

test("keeps raw scores but caps company concentration in a sufficiently broad pool", () => {
  const candidates = [
    ...Array.from({ length: 5 }, (_, index) => ({ id: `a${index}`, company: "Alpha", title: "ML Engineer", score: 100 - index })),
    ...["Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota"].map((company, index) => ({
      id: company,
      company,
      title: index % 2 ? "Software Engineer" : "Computer Vision Engineer",
      score: 90 - index,
    })),
  ];

  const selected = selectDiversePortfolio(candidates);
  const companies = selected.map(({ candidate }) => normalizeCompanyFamily(candidate.company));
  const alphaCount = companies.filter((company) => company === "alpha").length;

  assert.equal(selected.length, 10);
  assert.ok(new Set(companies).size >= 7);
  assert.ok(alphaCount <= 2);
  assert.equal(candidates[0].score, 100, "the selector must not rewrite raw scores");
});

test("does not rank blocked candidates and visibly relaxes caps for a thin pool", () => {
  const selected = selectDiversePortfolio([
    { id: "blocked", company: "Alpha", title: "ML Engineer", score: 100, actionable: false },
    { id: "a1", company: "Alpha", title: "ML Engineer", score: 90 },
    { id: "a2", company: "Alpha", title: "Software Engineer", score: 89 },
    { id: "a3", company: "Alpha", title: "Data Analyst", score: 88 },
  ], { topN: 3, minDistinctCompanies: 3, maxPerCompany: 1 });

  assert.deepEqual(selected.map(({ candidate }) => candidate.id), ["a1", "a2", "a3"]);
  assert.equal(selected[1].constraintMode, "company-relaxed");
  assert.equal(selected[2].constraintMode, "company-relaxed");
});
