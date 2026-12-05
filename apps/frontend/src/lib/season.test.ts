import { describe, expect, it } from "vitest";
import { choiceEnd, holidayOf, resolveTheme, seasonOf, themeOptions } from "./season";

describe("명절", () => {
  it("설·추석은 음력, 광복절은 8/15", () => {
    expect(holidayOf("2027-02-07")).toBe("seollal");
    expect(holidayOf("2027-09-15")).toBe("chuseok");
    expect(holidayOf("2026-09-25")).toBe("chuseok");
    expect(holidayOf("2026-08-15")).toBe("liberation");
    expect(holidayOf("2026-12-06")).toBeNull();
  });
});

describe("테마 고르기", () => {
  it("계절은 첫날에만 저절로, 크리스마스는 12/1~12/26 내내", () => {
    expect(resolveTheme("2027-03-01", null, false)).toBe("spring");
    expect(resolveTheme("2027-03-02", null, false)).toBeNull();
    expect(resolveTheme("2026-12-06", null, false)).toBe("christmas");
    expect(resolveTheme("2026-12-27", null, false)).toBeNull();
  });

  it("고른 건 다음 계절 시작 전날까지", () => {
    expect(choiceEnd("2026-12-06")).toBe("2027-02-28");
    expect(choiceEnd("2027-03-01")).toBe("2027-05-31");
    expect(resolveTheme("2027-01-20", { theme: "spring", on: "2026-12-30" }, false)).toBe("spring");
  });

  it("고른 계절은 그 계절 끝까지, 크리스마스는 12/26까지", () => {
    expect(resolveTheme("2027-05-31", { theme: "spring", on: "2027-03-01" }, false)).toBe("spring");
    expect(resolveTheme("2027-06-02", { theme: "spring", on: "2027-03-01" }, false)).toBeNull();
    expect(resolveTheme("2026-12-20", { theme: "off", on: "2026-12-06" }, false)).toBeNull();
    expect(resolveTheme("2026-12-27", { theme: "christmas", on: "2026-12-06" }, false)).toBeNull();
  });

  it("생일 > 명절 > 계절, 그날 직접 고른 건 존중", () => {
    expect(resolveTheme("2026-12-06", null, true)).toBe("birthday");
    expect(resolveTheme("2026-08-15", { theme: "summer", on: "2026-08-01" }, false)).toBe("liberation");
    expect(resolveTheme("2026-08-15", null, true)).toBe("birthday");
    expect(resolveTheme("2026-08-15", { theme: "off", on: "2026-08-15" }, true)).toBeNull();
    expect(resolveTheme("2026-08-16", { theme: "summer", on: "2026-08-01" }, false)).toBe("summer");
  });

  it("메뉴: 생일(있으면) · 지금 계절 · 명절 셋", () => {
    expect(themeOptions("2026-12-06", true)).toEqual(["birthday", "spring", "summer", "autumn", "christmas", "seollal", "chuseok", "liberation"]);
    expect(themeOptions("2027-01-10", false)).toEqual(["spring", "summer", "autumn", "seollal", "chuseok", "liberation"]);
    expect(seasonOf("2027-01-10")).toBeNull();
  });
});
