import { describe, expect, it } from "vitest";
import { isBirthday, kstMonthDay, visibleBirthdays } from "./birthdays";

describe("birthdays", () => {
  it("compares month-day in Korea time", () => {
    // 12월 2일 15:30 UTC = 12월 3일 00:30 KST
    const now = new Date("2026-12-02T15:30:00Z");
    expect(kstMonthDay(now)).toBe("12-03");
    expect(isBirthday("2001-12-03", now)).toBe(true);
    expect(isBirthday("2001-12-02", now)).toBe(false);
  });

  it("shows birthdays only to cohorts within one of theirs, acting or alumni", () => {
    const people = [
      { notionPageId: "a", name: "액팅 20기", cohort: "20", acting: true },
      { notionPageId: "b", name: "졸업 19기", cohort: "19", acting: false },
      { notionPageId: "c", name: "졸업 15기", cohort: "15", acting: false },
    ];
    const names = (v: string | null) => visibleBirthdays(people, v).map((p) => p.name);
    expect(names("21")).toEqual(["액팅 20기"]);
    expect(names("20")).toEqual(["액팅 20기", "졸업 19기"]);
    expect(names("19")).toEqual(["액팅 20기", "졸업 19기"]);
    expect(names("18")).toEqual(["졸업 19기"]);
    expect(names("16")).toEqual(["졸업 15기"]);
    expect(names("17")).toEqual([]);
    expect(names(null)).toEqual([]);
  });
});
