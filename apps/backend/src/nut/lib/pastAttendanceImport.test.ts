import { describe, expect, it } from "vitest";
import {
  APP_OWNED_FROM,
  attendanceId,
  classifyCell,
  headerDate,
  isAttendanceTab,
  isListTab,
  parseListTab,
  parseMatrixTab,
  toAttendanceRow,
} from "./pastAttendanceImport";

const h1 = { start: "2025-01-01", end: "2025-06-30" };
const h2 = { start: "2020-07-01", end: "2020-12-31" };

describe("classifyCell", () => {
  it("출석·세션 없음·메모는 기록이 아니다", () => {
    for (const raw of ["", "O", "출", "-", "휴회", "추석연휴", "(세션 없음)", "0", "0.0", "사유 비대면"]) expect(classifyCell(raw)).toBeNull();
  });
  it("사유·부분·무단과 지각 분을 읽는다", () => {
    expect(classifyCell("무단지각(5분)")).toEqual({ type: "late", excuse: "unexcused", minutesLate: 5, tier: null });
    expect(classifyCell("2분 무단지각")).toMatchObject({ type: "late", excuse: "unexcused", minutesLate: 2 });
    expect(classifyCell("지각 (14분)")).toMatchObject({ excuse: "unexcused", minutesLate: 14 });
    expect(classifyCell("사유지각 (1시간)")).toMatchObject({ excuse: "excused", minutesLate: 60 });
    expect(classifyCell("사유지각 55분")).toMatchObject({ excuse: "excused", minutesLate: 55 });
    expect(classifyCell("7분(과외)")).toMatchObject({ type: "late", minutesLate: 7 });
    expect(classifyCell("사유 결석(출장)")).toEqual({ type: "absent", excuse: "excused", minutesLate: null, tier: null });
    expect(classifyCell("인정결석(병원)")).toMatchObject({ type: "absent", excuse: "excused" });
    expect(classifyCell("부분결석")).toMatchObject({ type: "absent", excuse: "partial" });
    expect(classifyCell("무단 결석")).toMatchObject({ type: "absent", excuse: "unexcused" });
  });
  it("25-1H·25-2H의 숫자만 적은 칸은 무단지각 분", () => {
    expect(classifyCell("17.0")).toEqual({ type: "late", excuse: "unexcused", minutesLate: 17, tier: null });
  });
  it("지각 분 없이 구간만 있으면 tier를 넣는다", () => {
    expect(classifyCell("무단지각(<10m)")).toMatchObject({ minutesLate: null, tier: "late-unexcused-under5" });
    expect(classifyCell("지각 (<10m)")).toMatchObject({ tier: "late-unexcused-under5" });
    expect(classifyCell("무단지각(>10m)")).toMatchObject({ tier: "late-unexcused-5to30" });
    expect(classifyCell("무단지각")).toMatchObject({ tier: "late-unexcused-5to30" });
    expect(classifyCell("지각")).toMatchObject({ tier: "late-unexcused-under5" });
    expect(classifyCell("부분사유지각")).toMatchObject({ excuse: "partial", tier: "late-partial-under30" });
    expect(classifyCell("사유지각(>10m)")).toMatchObject({ excuse: "excused", tier: null });
  });
  it("'결석'만 적힌 칸은 부분사유 결석", () => {
    expect(classifyCell("결석(아픔)")).toMatchObject({ type: "absent", excuse: "partial" });
  });
  it("퀘스트", () => {
    expect(classifyCell("지각제출")).toMatchObject({ type: "quest", excuse: "partial" });
    expect(classifyCell("퀘스트 미제출")).toMatchObject({ type: "quest", excuse: "unexcused" });
  });
});

describe("headerDate", () => {
  it("시리얼·yymmdd·글 속 날짜", () => {
    expect(headerDate("45661.0")).toBe("2025-01-04");
    expect(headerDate("180918.0")).toBe("2018-09-18");
    expect(headerDate("2021-01-07(목)")).toBe("2021-01-07");
    expect(headerDate("2026.5.9.(중간공유회)")).toBe("2026-05-09");
    expect(headerDate("리허설 2차(2023-09-01)")).toBe("2023-09-01");
    expect(headerDate("중간공유회")).toBeNull();
    expect(headerDate("7.0")).toBeNull();
  });
});

describe("parseMatrixTab", () => {
  it("기수 줄·이름 열·병합된 머리 칸·연도 오타·합계 열을 처리한다", () => {
    const rows = [
      [],
      ["", "", "2025.1.4", "", "2024.1.9", "메모", "2025.1.11", "", "결석"],
      ["", "1기", "", "퀘스트", "", "", "", "", ""],
      ["", "가나다", "무단결석", "지각제출", "", "가나다", "8.0", "", "1.0"],
      ["", "라마", "O", "", "사유지각"],
      [],
      ["", "2기"],
      ["", "바사", "", "", "", "", "부분결석", "무단결석"],
      ["", "", "종류"],
      ["", "", "무단지각", "지각한 n분의 n 기재"],
    ];
    const { records, warnings } = parseMatrixTab(rows, h1);
    expect(records.map(({ row, col, date, name, type, excuse, minutesLate }) => ({ row, col, date, name, type, excuse, minutesLate }))).toEqual([
      { row: 4, col: 2, date: "2025-01-04", name: "가나다", type: "absent", excuse: "unexcused", minutesLate: null },
      { row: 4, col: 3, date: "2025-01-04", name: "가나다", type: "quest", excuse: "partial", minutesLate: null },
      { row: 4, col: 6, date: "2025-01-11", name: "가나다", type: "late", excuse: "unexcused", minutesLate: 8 },
      { row: 5, col: 4, date: "2025-01-09", name: "라마", type: "late", excuse: "excused", minutesLate: null },
      { row: 8, col: 6, date: "2025-01-11", name: "바사", type: "absent", excuse: "partial", minutesLate: null },
    ]);
    expect(warnings[0]).toContain("2024-01-09 → 2025-01-09");
  });
  it("프로젝트마다 머리 줄이 있는 탭(첫 칸이 프로젝트 이름)", () => {
    const rows = [
      ["프로젝트A", "2021-01-07(목)", "2021-01-10(일)", "2021-01-11(월)", "", "결석"],
      ["가나", "O", "무단결석", "O", "", "1.0"],
      [],
      ["프로젝트B", "2021-01-09(토)", "2021-01-12(화)", "2021-01-14(목)"],
      ["다라", "지각 (>10m)", "O", "O"],
    ];
    const { records } = parseMatrixTab(rows, h2);
    expect(records.map((r) => [r.name, r.date, r.project, r.type, r.tier])).toEqual([
      ["가나", "2021-01-10", "프로젝트A", "absent", null],
      ["다라", "2021-01-09", "프로젝트B", "late", "late-unexcused-5to30"],
    ]);
  });
  it("알 수 없는 칸은 경고로 모은다", () => {
    const { records, warnings } = parseMatrixTab([["1기", "45661", "45663", "45665"], ["가나", "??", "??", "O"]], h1);
    expect(records).toEqual([]);
    expect(warnings).toEqual(["출결로 읽지 않은 칸 2개: ??×2"]);
  });
});

describe("parseListTab", () => {
  it("결석으로 찍혔어도 지각량이 있으면 지각", () => {
    const rows = [
      ["날짜", "이름", "지각 종류", "지각량"],
      ["46217.0", "가나다", "사유결석"],
      ["46249.0", "라마", "무단결석", "9.0"],
      ["46279.0", "바사", "무단지각", "32.0"],
    ];
    expect(isListTab(rows)).toBe(true);
    const { records } = parseListTab(rows, { start: "2026-07-01", end: "2026-12-31" });
    expect(records.map((r) => [r.date, r.name, r.type, r.excuse, r.minutesLate])).toEqual([
      ["2026-07-14", "가나다", "absent", "excused", null],
      ["2026-08-15", "라마", "late", "unexcused", 9],
      ["2026-09-14", "바사", "late", "unexcused", 32],
    ]);
    // 26-4Q부터는 앱이 직접 기록해서 스크립트가 건너뛴다.
    expect(records.filter((r) => r.date < APP_OWNED_FROM)).toHaveLength(2);
  });
});

describe("ids·행", () => {
  it("같은 칸은 같은 id, 시트 출처를 메모에 남긴다", () => {
    const record = parseMatrixTab([["1기", "45661", "45663", "45665"], ["가나", "무단결석"]], h1).records[0]!;
    expect(attendanceId("25-1H", "출결(겨울+에듀)", record)).toBe(attendanceId("25-1H", "출결(겨울+에듀)", { row: 2, col: 1 }));
    expect(attendanceId("25-1H", "출결(겨울+에듀)", record)).not.toBe(attendanceId("25-1H", "출결(정규플젝)", record));
    expect(toAttendanceRow("25-1H", "출결", record)).toMatchObject({
      id: expect.stringMatching(/^att-sheet-25-1h-[0-9a-f]{8}-r2c1$/),
      source: "시트 가져오기",
      note: "25-1H 출결: 무단결석",
      email: null,
      minutesLate: null,
    });
  });
  it("출석 탭만 고른다", () => {
    expect(["출석", "출결(여름)", "방학 플젝 출결", "출석체크(여름+에듀)"].every(isAttendanceTab)).toBe(true);
    expect(["벌점벌금", "RollCall", "Arrivals", "회계"].some(isAttendanceTab)).toBe(false);
  });
});
