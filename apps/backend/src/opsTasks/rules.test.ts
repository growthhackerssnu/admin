import { describe, expect, it } from "vitest";
import { addDays, canUseHome, groupsOf, carryOver, fromNotionDate, inSeason, kstDate, kstMidnight } from "./rules";

describe("ops task rules", () => {
  it("stores all-day Notion dates at KST midnight and timed ones as given", () => {
    const a = fromNotionDate({ start: "2026-10-17", end: "2026-10-31" });
    expect(a.allDay).toBe(true);
    expect(a.startsAt!.toISOString()).toBe("2026-10-16T15:00:00.000Z");
    expect(kstDate(a.endsAt!)).toBe("2026-10-31");
    const b = fromNotionDate({ start: "2026-08-11T15:00:00.000+09:00", end: null });
    expect(b.allDay).toBe(false);
    expect(b.startsAt!.toISOString()).toBe("2026-08-11T06:00:00.000Z");
    expect(fromNotionDate(null)).toEqual({ startsAt: null, endsAt: null, allDay: true });
  });

  it("finds the same season in past years, across the new year", () => {
    expect(inSeason("2025-12-10", "2026-12-03")).toBe(1);
    expect(inSeason("2025-01-12", "2026-12-03")).toBe(2); // 2027-01-12로 옮겨야 창에 든다
    expect(inSeason("2026-01-10", "2026-12-03")).toBe(1); // 올해 1월 = 지난 기수의 1월
    expect(inSeason("2024-12-01", "2026-12-03")).toBe(2);
    expect(inSeason("2025-10-01", "2026-12-03")).toBe(false);
    expect(inSeason("2026-12-05", "2026-12-03")).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(kstDate(kstMidnight("2026-03-01"))).toBe("2026-03-01");
  });

  it("bumps cohort numbers when carrying a task over", () => {
    expect(carryOver("19-20기 MT")).toBe("20-21기 MT");
    expect(carryOver("20기 명함 발주")).toBe("21기 명함 발주");
    expect(carryOver("19기 4Q 프로젝트 배정")).toBe("20기 4Q 프로젝트 배정");
    expect(carryOver("신년회 카드뉴스 제작")).toBe("신년회 카드뉴스 제작");
    expect(carryOver("[251228] 1차 운영진 회의")).toBe("1차 운영진 회의");
  });

  it("lets only the team, president, vice president and admins into a team home", () => {
    expect(canUseHome("acting", ["external_member"], "DH")).toBe(true);
    expect(canUseHome("acting", ["edu_member"], "HR")).toBe(true);
    expect(canUseHome("acting", ["vice_president"], "PR")).toBe(true);
    expect(canUseHome("acting", ["treasurer"], "DH")).toBe(false);
    expect(canUseHome("acting", ["hr_member"], "DH")).toBe(false);
    expect(canUseHome("admin", [], "PR")).toBe(true);
  });

  it("puts people in @ groups by role", () => {
    expect(groupsOf("acting", ["edu_member"])).toEqual(["gh", "hr", "edu"]);
    expect(groupsOf("acting", ["treasurer", "external_member"])).toEqual(["gh", "dh", "nut"]);
    expect(groupsOf("alumni", [])).toEqual([]);
  });
});
