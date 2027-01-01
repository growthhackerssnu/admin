import { describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ notion: vi.fn(), members: vi.fn(), row: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { member: { findMany: h.members }, peopleCache: { findUnique: h.row, upsert: h.save } } }));
vi.mock("@/hr/lib/notionOptions", async (original) => ({ ...(await original<object>()), notionApi: h.notion }));
import { COHORT, currentQuarter, namesPeriod, QUARTER, shiftValue, shiftView, widenCohortFilters } from "./cohortSwitch";

describe("shiftValue", () => {
  it("기수: 옛 운영 기수부터 시작하는 것만 한 칸 민다", () => {
    expect(shiftValue(COHORT, "19기", 19, 20)).toBe("20기");
    expect(shiftValue(COHORT, ["20", "19"], 19, 20)).toEqual(["21", "20"]);
    expect(shiftValue(COHORT, "20기", 19, 20)).toBeNull();
    expect(shiftValue(COHORT, ["19", "13기 이전"], 19, 20)).toBeNull();
  });
  it("기수: 아직 없는 기수는 걸지 않는다", () => {
    expect(shiftValue(COHORT, ["20", "19"], 19, 20, 20)).toEqual(["20"]);
    expect(shiftValue(COHORT, ["19", "20"], 19, 20, 21)).toEqual(["20", "21"]);
  });
  it("분기: 해를 넘긴다", () => {
    const q = (t: string) => QUARTER.parse(t)!;
    expect(shiftValue(QUARTER, "26-4Q", q("26-4Q"), q("27-1Q"))).toBe("27-1Q");
    expect(shiftValue(QUARTER, ["27-1Q", "26-4Q"], q("26-4Q"), q("27-1Q"))).toEqual(["27-2Q", "27-1Q"]);
    expect(shiftValue(QUARTER, "27-1Q", q("26-4Q"), q("27-1Q"))).toBeNull();
    expect(currentQuarter(new Date("2026-12-31T15:10:00Z"))).toBe(q("27-1Q"));
  });
});

it("shiftView는 기수 속성의 조건만, quick_filters와 묶인 filter 안에서 바꾼다", () => {
  const view = {
    quick_filters: { a: { select: { equals: "19기" } }, b: { select: { equals: "19기" } }, c: { multi_select: { contains: "HR" } } },
    filter: { and: [{ property: "운영 기수", select: { equals: "19기" } }, { or: [{ property: "a", select: { does_not_equal: "19기" } }] }] },
  };
  const used: string[] = [];
  expect(shiftView(COHORT, view, (p) => p === "a" || p === "운영 기수", 19, 20, (_, n) => used.push(...n))).toEqual({
    quick_filters: { a: { select: { equals: "20기" } } },
    filter: { and: [{ property: "운영 기수", select: { equals: "20기" } }, { or: [{ property: "a", select: { does_not_equal: "19기" } }] }] },
  });
  expect(used).toEqual(["20기", "20기"]);
  expect(shiftView(COHORT, view, () => false, 19, 20)).toBeNull();
});

it("이름에 기수·분기가 있으면 기록", () => {
  expect(["19기 대협팀장 To-Do List", "26-4Q", "[00기] 폴더"].every(namesPeriod)).toBe(true);
  expect(["HR팀 회의", "현재 프로젝트", "Great Big PR"].some(namesPeriod)).toBe(false);
});

describe("widenCohortFilters", () => {
  const equals = (value: unknown) => ({ quick_filters: { a: { select: { equals: value } } } });
  const waiting = [{ id: "v1", label: "People 대외협력팀", source: "ds", now: equals(["20"]), full: equals(["20", "21"]), names: [["a", ["20", "21"]]] }];
  const run = async (newest: string, current: unknown) => {
    vi.clearAllMocks();
    h.row.mockResolvedValue({ data: { from: 19, to: 20, state: "done", waiting } });
    h.members.mockResolvedValue([{ claimedPersonEntry: { cohortNormalized: newest } }]);
    h.notion.mockImplementation(async (path: string) => (path.startsWith("views/") ? equals(current) : { id: "ds", properties: { 기수: { id: "a", select: { options: [{ name: "21" }, { name: "20" }] } } } }));
    return widenCohortFilters();
  };
  const patched = () => h.notion.mock.calls.filter((c) => c[1] === "PATCH");

  it("다음 기수가 들어오면 넓히고 목록을 비운다", async () => {
    expect(await run("21", "20")).toBe(1);
    expect(patched()).toEqual([["views/v1", "PATCH", equals(["20", "21"])]]);
    expect(h.save.mock.calls[0]![0].update.data.waiting).toEqual([]);
  });
  it("다음 기수가 없으면 그대로, 사람이 고친 보기도 그대로 둔다", async () => {
    expect(await run("20", "20")).toBe(0);
    expect(h.notion).not.toHaveBeenCalled();
    expect(await run("21", "18")).toBe(0);
    expect(patched()).toEqual([]);
  });
});
