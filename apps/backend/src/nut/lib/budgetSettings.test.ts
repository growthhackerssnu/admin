import { describe, expect, it } from "vitest";
import { advanceNames, billedIn, finesLineName, toQuarterTerms, evaluateFormula, fillCohort, nodesToCarry, parameterValues, periodSeason } from "./financeRepository";

// 2026 하반기 내부운영 시트 '예산안'·'진행안'의 값. 설정을 옮긴 뒤에도 같은 예산이 나와야 한다.
const sheet = parameterValues(
  Object.entries({
    "business-senior": 6, "business-junior": 5, "hr-senior": 6, "hr-junior": 5, "pr-senior": 3, "pr-junior": 3,
    "summer-interns": 1, "summer-teams": 3, "next-teams": 5,
    "summer-support-per-person": 80000, "summer-tech-per-month": 130000, "summer-tech-months": 2, "side-project-tech": 100000,
    "next-support-per-person": 130000, "next-tech-per-month": 150000, "next-tech-months": 3,
    "ops-support-per-person": 30000, "uniform-per-person": 50000, "mentoring-per-person": 25000,
    "rookie-per-person": 20000, "event-per-person": 20000,
    "usd-krw": 1500, "slack-usd-per-seat": 8.75, "slack-months-senior": 4.5, "slack-months-junior": 3,
    "gsuite-usd-per-month": 15.84, "gsuite-months": 6,
  }).map(([id, value]) => ({ id, value })),
);

describe("budget settings", () => {
  it("derives totals from team headcounts like the sheet", () => {
    expect(sheet.get("cohort-senior")).toBe(15);
    expect(sheet.get("cohort-junior")).toBe(13);
    expect(sheet.get("summer-participants")).toBe(14);
    expect(sheet.get("next-participants")).toBe(28);
  });

  it.each([
    ["round(slack-usd-per-seat * usd-krw * (cohort-senior * slack-months-senior + cohort-junior * slack-months-junior) / 10000) * 10000", 1400000],
    ["gsuite-usd-per-month * gsuite-months * usd-krw", 142560],
    ["summer-tech-per-month * summer-tech-months * summer-teams + side-project-tech", 880000],
    ["next-support-per-person * next-participants", 3640000],
    ["ops-support-per-person * (hr-senior * 2 + hr-junior)", 510000],
    ["event-per-person * ceil((cohort-senior + cohort-junior) / 2)", 280000],
  ])("%s = %i", (formula, expected) => {
    expect(evaluateFormula(formula, sheet)).toBe(expected);
  });

  it("advances cohort and term numbers in item names for the next half-year", () => {
    expect(advanceNames("19기 + 20기 단체복 지원 - 후리스")).toBe("20기 + 21기 단체복 지원 - 후리스");
    expect(advanceNames("26-S 방학 프로젝트 팀 지원비")).toBe("26-W 방학 프로젝트 팀 지원비");
    expect(advanceNames("26-2 정규 프로젝트 기술 지원비")).toBe("27-1 정규 프로젝트 기술 지원비");
    expect(advanceNames("G-SUITE")).toBe("G-SUITE");
    expect(advanceNames("26-3Q 방학 프로젝트 기말공유회")).toBe("27-1Q 방학 프로젝트 기말공유회");
    expect(advanceNames("26-4Q 정규 프로젝트 종강총회")).toBe("27-2Q 정규 프로젝트 종강총회");
    expect(advanceNames("26-3Q, 4Q 벌금 총계")).toBe("27-1Q, 2Q 벌금 총계");
    expect(advanceNames("27-1Q, 2Q 벌금 총계")).toBe("27-3Q, 4Q 벌금 총계");
  });
  it("turns old semester terms into quarters for budget items", () => {
    expect(toQuarterTerms("26-W 방학 프로젝트 팀 지원비")).toBe("27-1Q 방학 프로젝트 팀 지원비");
    expect(toQuarterTerms("27-1 정규 프로젝트 중간공유회")).toBe("27-2Q 정규 프로젝트 중간공유회");
    expect(toQuarterTerms("26-S 방학")).toBe("26-3Q 방학");
    expect(toQuarterTerms("26-2 정규")).toBe("26-4Q 정규");
    expect(toQuarterTerms("27-1Q 그대로")).toBe("27-1Q 그대로");
    expect(toQuarterTerms("20기 + 21기 단체복")).toBe("20기 + 21기 단체복");
  });
  it("names the fines income line after the term's quarters", () => {
    expect(finesLineName("2026-2h")).toBe("26-3Q, 4Q 벌금 총계");
    expect(finesLineName("2027-1h")).toBe("27-1Q, 2Q 벌금 총계");
    expect(fillCohort("대협 {senior}기 · {junior}기", 19)).toBe("대협 19기 · 20기");
  });

  it("changing a team headcount flows into the totals", () => {
    const more = parameterValues([...sheet].filter(([id]) => !id.startsWith("cohort") && !id.endsWith("participants")).map(([id, value]) => ({ id, value: id === "hr-junior" ? 6 : value })));
    expect(more.get("cohort-junior")).toBe(14);
    expect(more.get("next-participants")).toBe(29);
  });

  it("bills seasonal items only in their half-year", () => {
    expect(periodSeason(new Date("2027-01-01T00:00:00Z"))).toBe("spring");
    expect(periodSeason(new Date("2026-07-01T00:00:00Z"))).toBe("fall");
    expect(billedIn("spring", "spring")).toBe(true);
    expect(billedIn("fall", "spring")).toBe(false);
    expect(billedIn("every", "fall")).toBe(true);
    expect(billedIn("once", "fall")).toBe(true);
  });

  it("drops one-off items, and parents left empty, when carrying to a new half-year", () => {
    const kept = nodesToCarry([
      { id: "major", parentId: null, billing: "every" },
      { id: "etc", parentId: "major", billing: "every" },
      { id: "incorporation", parentId: "etc", billing: "once" },
      { id: "study", parentId: "major", billing: "every" },
      { id: "notion", parentId: "study", billing: "spring" },
    ]);
    expect(kept.map((node) => node.id)).toEqual(["major", "study", "notion"]);
  });
});
