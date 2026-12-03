import { describe, expect, it } from "vitest";
import { isBirthday, kstMonthDay } from "./birthdays";

describe("birthdays", () => {
  it("compares month-day in Korea time", () => {
    // 12월 2일 15:30 UTC = 12월 3일 00:30 KST
    const now = new Date("2026-12-02T15:30:00Z");
    expect(kstMonthDay(now)).toBe("12-03");
    expect(isBirthday("2001-12-03", now)).toBe(true);
    expect(isBirthday("2001-12-02", now)).toBe(false);
  });
});
