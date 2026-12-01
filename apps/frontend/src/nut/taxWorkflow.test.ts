import { describe, expect, it } from "vitest";
import { CORPORATE_STEPS, VAT_STEPS, WITHHOLDING_STEPS, dDayLabel, daysLeft, toCsv } from "./taxWorkflow";

describe("tax workflow", () => {
  it("labels deadlines by days left", () => {
    expect(daysLeft("2026-12-10", "2026-11-29")).toBe(11);
    expect(dDayLabel("2026-12-10", "2026-11-29")).toBe("D-11");
    expect(dDayLabel("2026-11-29", "2026-11-29")).toBe("D-day");
    expect(dDayLabel("2026-11-28", "2026-11-29")).toBe("지남");
  });

  it("quotes CSV cells that need it", () => {
    expect(toCsv([["날짜", "내용"], ["2026-11-01", 'A, "B"'], [1, "x\ny"]])).toBe(
      '날짜,내용\n2026-11-01,"A, ""B"""\n1,"x\ny"',
    );
  });

  // 단계 id는 저장 키(…:step:<id>)가 되므로 백엔드 정규식 [a-z0-9-]+ 에 맞고 겹치지 않아야 한다.
  it("uses storable, unique step ids", () => {
    for (const steps of [CORPORATE_STEPS, VAT_STEPS, WITHHOLDING_STEPS]) {
      const ids = steps.map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  // 신고·납부 단계는 실제로 하는 곳(홈택스·위택스) 링크가 있어야 한다.
  it("links filing and payment steps to https sites", () => {
    for (const steps of [CORPORATE_STEPS, VAT_STEPS, WITHHOLDING_STEPS])
      for (const step of steps) {
        if (["file", "pay", "local"].includes(step.id)) expect(step.links?.length).toBeGreaterThan(0);
        for (const link of step.links ?? []) expect(link.url).toMatch(/^https:\/\//);
      }
  });
});
