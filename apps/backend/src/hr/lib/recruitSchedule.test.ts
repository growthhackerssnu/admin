import { describe, expect, it } from "vitest";
import { autoSchedule, blocksOf, slotStarts } from "./recruitSchedule";

const days = [{ date: "2026-09-05", from: "10:00", to: "13:00" }];
const base = { excluded: [], start: null, panel: {} };

describe("면접 자동 배정", () => {
  it("슬롯은 30분 간격, 끝이 시간대를 넘지 않게", () => {
    expect(slotStarts(days)).toEqual(["2026-09-05T10:00", "2026-09-05T10:30", "2026-09-05T11:00", "2026-09-05T11:30"]);
    expect(blocksOf("2026-09-05T10:30")).toEqual(["2026-09-05T10:30", "2026-09-05T11:00", "2026-09-05T11:30"]);
  });
  it("같은 전형 방은 90분 안에 겹치지 않고, 지인·불가 시간을 피한다", () => {
    const members = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const r = autoSchedule({
      days,
      pool: { e: { unavailable: ["2026-09-05T10:00"] } },
      members,
      applicants: [
        { id: "x", track: "DA", availability: null, ...base, excluded: ["a"] },
        { id: "y", track: "DA", availability: null, ...base },
      ],
    });
    expect(r.failed).toEqual([]);
    const x = r.assigned.find((s) => s.id === "x")!;
    const y = r.assigned.find((s) => s.id === "y")!;
    expect(Object.values(x.panel)).not.toContain("a");
    // 두 DA 면접은 10:00과 11:30(90분 간격)
    expect([x.start, y.start].sort()).toEqual(["2026-09-05T10:00", "2026-09-05T11:30"]);
    const at10 = x.start === "2026-09-05T10:00" ? x : y;
    expect(Object.values(at10.panel)).not.toContain("e");
  });
  it("가능한 시간이 좁은 지원자부터, 안 되면 이유를 알려 준다", () => {
    const r = autoSchedule({
      days,
      pool: {},
      members: ["a", "b", "c", "d"],
      applicants: [
        { id: "wide", track: "DS", availability: null, ...base },
        { id: "narrow", track: "DA", availability: blocksOf("2026-09-05T10:00"), ...base },
        { id: "none", track: "DA", availability: ["2026-09-05T12:30"], ...base },
      ],
    });
    expect(r.assigned.find((s) => s.id === "narrow")!.start).toBe("2026-09-05T10:00");
    // 면접관이 4명뿐이라 wide는 narrow와 면접 시간이 안 겹치는 때로
    expect(r.assigned.find((s) => s.id === "wide")!.start >= "2026-09-05T11:00").toBe(true);
    expect(r.failed.map((f) => f.id)).toEqual(["none"]);
  });
});
