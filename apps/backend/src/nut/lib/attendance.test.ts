import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/hr/lib/peopleCache", () => ({ getPeopleList: async () => [] }));
const { DEFAULT_RULES, latestOpened, penalty, quarterOfDate, parseQuarter, quarterRange, checkQuarterEnd, cohortsInQuarter, fallbackOperatingCohort, resetsInQuarter, rosterFor } =
  await import("./attendance");

const late = (excuse: "partial" | "unexcused", minutesLate: number | null) => penalty({ type: "late", excuse, minutesLate });

// 벌점벌금(여름+에듀) 탭의 열과 수식(벌점 1·3·1·2·5·3·5·1·2, 벌금 0·1만·5천·1만·2만·1만·2만·5천·1만)과 같은지.
describe("penalty", () => {
  it("grades unexcused lateness by share of a 3-hour session like the sheet", () => {
    expect(late("unexcused", 6)).toMatchObject({ label: "무단지각(<5%)", points: 1, fine: 5000 }); // 이수정 6분
    expect(late("unexcused", 9)).toMatchObject({ label: "무단지각(5~30%)", points: 2, fine: 10000 }); // 5% 경계
    expect(late("unexcused", 39)).toMatchObject({ label: "무단지각(5~30%)", points: 2, fine: 10000 }); // 한지원 39분
    expect(late("unexcused", 60)).toMatchObject({ label: "무단지각(>30%)", points: 5, fine: 20000 });
  });

  it("charges partial excuses and absences", () => {
    expect(late("partial", 15)).toMatchObject({ points: 1, fine: 0 });
    expect(late("partial", 60)).toMatchObject({ points: 3, fine: 10000 });
    expect(penalty({ type: "absent", excuse: "partial", minutesLate: null })).toMatchObject({ points: 3, fine: 10000 });
    expect(penalty({ type: "absent", excuse: "unexcused", minutesLate: null })).toMatchObject({ points: 5, fine: 20000 });
    expect(penalty({ type: "quest", excuse: "unexcused", minutesLate: null })).toMatchObject({ points: 2, fine: 10000 });
  });

  it("never charges a full excuse and waits for minutes before charging lateness", () => {
    expect(penalty({ type: "absent", excuse: "excused", minutesLate: null })).toMatchObject({ points: 0, fine: 0 });
    expect(late("unexcused", null)).toMatchObject({ points: 0, needsMinutes: true });
  });

  it("uses the period's own rates and session length", () => {
    const rules = {
      sessionMinutes: 120,
      rates: { ...DEFAULT_RULES.rates, "late-unexcused-5to30": { points: 4, fine: 15000 } },
    };
    // 9분은 3시간 기준으론 5% 경계지만 2시간 기준으론 7.5%다.
    expect(penalty({ type: "late", excuse: "unexcused", minutesLate: 9 }, rules)).toMatchObject({ points: 4, fine: 15000 });
    expect(penalty({ type: "late", excuse: "unexcused", minutesLate: 5 }, rules)).toMatchObject({ points: 1, fine: 5000 });
  });

  it("lets a manual tier override the automatic one only while it matches the excuse", () => {
    expect(penalty({ type: "late", excuse: "unexcused", minutesLate: 6, tier: "late-unexcused-over30" })).toMatchObject({ points: 5, manual: true });
    expect(penalty({ type: "late", excuse: "unexcused", minutesLate: null, tier: "late-unexcused-5to30" })).toMatchObject({ points: 2, fine: 10000 });
    // 사유를 부분사유로 바꾸면 무단지각 구간은 무시하고 자동으로 돌아간다.
    expect(penalty({ type: "late", excuse: "partial", minutesLate: 6, tier: "late-unexcused-over30" })).toMatchObject({ points: 1, fine: 0, tier: "late-partial-under30" });
  });
});

describe("quarters", () => {
  it("lists a next quarter opened ahead by an earlier end", () => {
    const current = quarterOfDate("2026-12-06");
    expect(latestOpened(current, {}).key).toBe("26-4Q");
    expect(latestOpened(current, { "26-3Q": "2026-10-03" }).key).toBe("26-4Q");
    const ends = { "26-4Q": "2026-12-19" };
    expect(latestOpened(quarterOfDate("2026-12-06", ends), ends)).toMatchObject({ key: "27-1Q", start: "2026-12-20" });
  });
  it("buckets dates by quarter periods that run vacation quarters through the 에듀세션", () => {
    // 26-3Q(여름+에듀)는 에듀세션이 끝난 10월 3일까지, 26-4Q는 그다음 날부터.
    expect(quarterOfDate("2026-10-03")).toMatchObject({ key: "26-3Q", start: "2026-07-01", end: "2026-10-03" });
    expect(quarterOfDate("2026-10-04")).toMatchObject({ key: "26-4Q", start: "2026-10-04", end: "2026-12-31" });
    expect(quarterOfDate("2026-09-14").key).toBe("26-3Q");
    // 시트로 확인한 끝 날짜: 25-1Q는 4/3(겨울+에듀), 25-3Q는 10/2(여름+에듀).
    expect(quarterOfDate("2025-04-03")).toMatchObject({ key: "25-1Q", start: "2025-01-01" });
    expect(quarterOfDate("2025-04-04")).toMatchObject({ key: "25-2Q", end: "2025-06-30" });
    expect(quarterOfDate("2025-10-02").key).toBe("25-3Q");
    // 2024년까지는 방학 쿼터가 달력대로: 1Q 2월 말, 3Q 8월 말.
    expect(quarterOfDate("2024-09-06").key).toBe("24-4Q");
    expect(quarterOfDate("2024-02-29").key).toBe("24-1Q");
    expect(parseQuarter("26-4Q")).toEqual(quarterOfDate("2026-11-29"));
    expect(parseQuarter("2026-2h")).toBeNull();
  });

  it("uses saved end dates and keeps quarters contiguous", () => {
    const ends = { "26-1Q": "2026-04-11", "25-4Q": "2025-12-20" };
    expect(parseQuarter("26-1Q", ends)).toMatchObject({ start: "2025-12-21", end: "2026-04-11" });
    expect(parseQuarter("26-2Q", ends)).toMatchObject({ start: "2026-04-12" });
    expect(quarterOfDate("2025-12-25", ends).key).toBe("26-1Q"); // 해를 넘겨 시작한 쿼터
    expect(quarterOfDate("2026-04-12", ends).key).toBe("26-2Q");
  });

  it("refuses an end that empties this quarter or swallows the next", () => {
    const q3 = parseQuarter("26-3Q")!;
    expect(checkQuarterEnd(q3, "2026-10-10")).toBeNull();
    expect(checkQuarterEnd(q3, "2026-07-01")).toBeNull(); // 하루짜리는 된다
    expect(checkQuarterEnd(q3, "2026-06-30")).toContain("2026-07-01에 시작");
    expect(checkQuarterEnd(q3, "2026-12-31")).toContain("26-4Q");
  });

  it("lists quarters newest first across a year boundary", () => {
    expect(quarterRange(parseQuarter("25-3Q")!, parseQuarter("26-2Q")!).map((q) => q.key)).toEqual(["26-2Q", "26-1Q", "25-4Q", "25-3Q"]);
  });

  it("maps quarters to the cohorts active then", () => {
    // 2026 2H 운영 기수 = 19기: 여름(3Q)은 19기만, 2학기(4Q)는 신입 20기도.
    expect(cohortsInQuarter(parseQuarter("26-3Q")!, 19)).toEqual([19]);
    expect(cohortsInQuarter(parseQuarter("26-4Q")!, 19)).toEqual([19, 20]);
    expect(fallbackOperatingCohort(parseQuarter("26-4Q")!)).toBe(19);
    expect(fallbackOperatingCohort(parseQuarter("26-2Q")!)).toBe(18);
    expect(fallbackOperatingCohort(parseQuarter("25-1Q")!)).toBe(16);
  });
});

describe("resetsInQuarter", () => {
  const reset = (clearedThrough: string, createdAt: string) => ({ clearedThrough, createdAt });

  it("only counts resets made within the quarter, latest first", () => {
    const result = resetsInQuarter(
      [reset("2026-08-31", "2026-09-01"), reset("2026-10-10", "2026-10-11"), reset("2026-11-01", "2026-11-02")],
      parseQuarter("26-4Q")!,
    );
    expect(result.clearedThrough).toBe("2026-11-01");
    expect(result.resets.map((r) => r.clearedThrough)).toEqual(["2026-11-01", "2026-10-10"]);
    // 지난 쿼터의 초기화는 이 쿼터와 상관없다.
    expect(resetsInQuarter([reset("2026-08-31", "2026-09-01")], parseQuarter("26-4Q")!).clearedThrough).toBeNull();
  });

  it("ignores a reset through the quarter's last day so past totals stay visible", () => {
    const result = resetsInQuarter([reset("2026-10-03", "2026-10-04")], parseQuarter("26-3Q")!);
    expect(result.clearedThrough).toBeNull();
    expect(result.resets).toHaveLength(1);
  });
});

describe("rosterFor", () => {
  const member = (email: string, cohort: string | null, role = "acting", active = true) => ({
    email,
    displayName: email,
    role,
    active,
    claimedPersonEntry: cohort ? { cohort } : null,
  });
  const members = [member("a19", "19"), member("b20", "20"), member("c18", "18", "alumni"), member("d17", "17", "alumni"), member("e19", "19", "acting", false)];

  it("uses today's acting members for the current quarter", () => {
    expect(rosterFor(members, { current: true, cohorts: [19, 20], recordEmails: new Set() }).map((m) => m.email)).toEqual(["a19", "b20"]);
  });

  it("uses the cohorts active then plus anyone with a record for a past quarter", () => {
    // 26-2Q(운영 18기, 신입 19기): 지금 alumni인 18기도, 나간 19기도 그때 명단이다. 20기는 아직 없다.
    const roster = rosterFor(members, { current: false, cohorts: [18, 19], recordEmails: new Set(["d17"]) });
    expect(roster.map((m) => m.email)).toEqual(["a19", "c18", "d17", "e19"]);
  });
});
