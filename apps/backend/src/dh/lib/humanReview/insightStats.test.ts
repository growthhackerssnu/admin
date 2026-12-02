import { describe, expect, it } from "vitest";
import { assignmentWeights, featureTable, fisherGreater, recommendationScore, type SentFacts } from "./insightStats";

const sent = (over: Partial<SentFacts>): SentFacts => ({
  replied: false, source: "TIPS", industryCodes: [], summary: "", recipientTitle: "CTO", channel: "linkedin",
  sentAt: new Date("2026-11-19T03:00:00Z"), ...over,
});

describe("분기 회고 통계", () => {
  it("fisherGreater matches the CEO split we saw (7 replies all among 69 of 131)", () => {
    expect(fisherGreater(131, 7, 69, 7)).toBeCloseTo(0.00967, 4);
    expect(fisherGreater(10, 0, 5, 0)).toBe(1);
  });

  it("marks only well-supported differences as significant and weights only company features", () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) => sent({ summary: "배송 플랫폼", replied: i < 5, recipientTitle: "CEO" })),
      ...Array.from({ length: 40 }, () => sent({ summary: "반도체 장비 소프트웨어" })),
    ];
    const table = featureTable(rows);
    const consumer = table.find((r) => r.feature === "소비자서비스" && r.value === "예")!;
    expect(consumer).toMatchObject({ replied: 5, total: 12, significant: true });
    expect(table.find((r) => r.feature === "받는사람" && r.value === "대표")!.significant).toBe(true);
    const weights = assignmentWeights(table, 5 / 52);
    expect(Object.keys(weights)).toEqual(["소비자서비스=예"]);
    expect(recommendationScore({ source: "TIPS", industryCodes: [], summary: "중고 거래 앱" }, weights)).toBeGreaterThan(0);
    expect(recommendationScore({ source: "TIPS", industryCodes: [], summary: "공정 장비" }, weights)).toBe(0);
  });

  it("does not call a 2-reply pattern significant", () => {
    const rows = [...Array.from({ length: 10 }, (_, i) => sent({ summary: "앱", replied: i < 2 })), ...Array.from({ length: 30 }, () => sent({}))];
    expect(featureTable(rows).some((r) => r.significant)).toBe(false);
  });
});
