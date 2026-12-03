import { describe, expect, it } from "vitest";
import { dueLabel, groupByDay, whenLabel } from "./dates";

describe("team home dates", () => {
  const today = "2026-12-03";
  it("labels due dates relative to today", () => {
    expect(dueLabel({ startsAt: "2026-11-30", endsAt: null }, today)).toEqual({ text: "3일 지남", tone: "danger" });
    expect(dueLabel({ startsAt: "2026-11-30", endsAt: "2026-12-18" }, today)).toEqual({ text: "12/18 (금)" });
    expect(dueLabel({ startsAt: "2026-12-03", endsAt: null }, today).tone).toBe("warning");
    expect(dueLabel({ startsAt: "2026-12-04", endsAt: null }, today).text).toBe("내일");
    expect(dueLabel({ startsAt: null, endsAt: null }, today).text).toBe("날짜 없음");
  });
  it("shows time, all-day or range end", () => {
    expect(whenLabel({ startsAt: "2026-12-04T07:00:00.000Z", endsAt: null, allDay: false })).toBe("16:00");
    expect(whenLabel({ startsAt: "2026-12-04", endsAt: null, allDay: true })).toBe("종일");
    expect(whenLabel({ startsAt: "2026-11-30", endsAt: "2026-12-18", allDay: true })).toBe("~12/18 (금)");
  });
  it("groups by day and pulls ongoing ranges into today", () => {
    const g = groupByDay([{ startsAt: "2026-12-05" }, { startsAt: "2026-11-30" }, { startsAt: "2026-12-03T01:00:00.000Z" }], today);
    expect(g.map(([d, ts]) => [d, ts.length])).toEqual([["2026-12-03", 2], ["2026-12-05", 1]]);
  });
});
