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

  it("shows alumni birthdays only to cohorts within one of theirs", () => {
    const people = [
      { notionPageId: "a", name: "액팅" },
      { notionPageId: "b", name: "졸업 19기", alumniCohort: "19" },
      { notionPageId: "c", name: "졸업 15기", alumniCohort: "15" },
    ];
    expect(visibleBirthdays(people, "19").map((p) => p.name)).toEqual(["액팅", "졸업 19기"]);
    expect(visibleBirthdays(people, "18").map((p) => p.name)).toEqual(["액팅", "졸업 19기"]);
    expect(visibleBirthdays(people, "20").map((p) => p.name)).toEqual(["액팅", "졸업 19기"]);
    expect(visibleBirthdays(people, "21").map((p) => p.name)).toEqual(["액팅"]);
    expect(visibleBirthdays(people, "16").map((p) => p.name)).toEqual(["액팅", "졸업 15기"]);
    expect(visibleBirthdays(people, "17").map((p) => p.name)).toEqual(["액팅"]);
    expect(visibleBirthdays(people, null).map((p) => p.name)).toEqual(["액팅"]);
  });
});
