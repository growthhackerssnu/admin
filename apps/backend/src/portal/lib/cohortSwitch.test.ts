import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { COHORT, currentQuarter, namesPeriod, QUARTER, shiftValue, shiftView } from "./cohortSwitch";

describe("shiftValue", () => {
  it("기수: 옛 운영 기수부터 시작하는 것만 한 칸 민다", () => {
    expect(shiftValue(COHORT, "19기", 19, 20)).toBe("20기");
    expect(shiftValue(COHORT, ["20", "19"], 19, 20)).toEqual(["21", "20"]);
    expect(shiftValue(COHORT, "20기", 19, 20)).toBeNull();
    expect(shiftValue(COHORT, ["19", "13기 이전"], 19, 20)).toBeNull();
  });
  it("팀 페이지의 사람 보기: 하나만 걸려 있어도 운영 기수와 다음 기수를 건다", () => {
    expect(shiftValue(COHORT, "19", 19, 20, true)).toEqual(["20", "21"]);
    expect(shiftValue(COHORT, ["20", "19"], 19, 20, true)).toEqual(["20", "21"]);
    expect(shiftValue(COHORT, "18", 19, 20, true)).toBeNull();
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
