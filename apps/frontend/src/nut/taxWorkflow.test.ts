import { describe, expect, it } from "vitest";
import { dDayLabel, daysLeft, toCsv } from "./taxWorkflow";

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
});
