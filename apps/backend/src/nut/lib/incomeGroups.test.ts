import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { placeIncomeLines } = await import("./financeRepository");

const groups = [
  { id: "carry", closed: false, kind: "carry" },
  { id: "project", closed: true, kind: "project" },
  { id: "other", closed: false, kind: null },
];
const place = (name: string, groupId: string | null) => {
  const [line] = placeIncomeLines([{ name, groupId }], groups);
  return [line!.groupId, line!.closedByParent];
};

describe("수입 줄의 대분류", () => {
  it("저장된 대분류를 그대로 쓴다(이름으로 짐작하지 않는다)", () => {
    expect(place("지각 벌금", "carry")).toEqual(["carry", false]);
  });
  it("대분류가 잠기면 아래 줄도 잠근 것으로 본다", () => {
    expect(place("26-W 인턴 학회비", "project")).toEqual(["project", true]);
  });
  it("계약에서 자동으로 생긴 줄은 프로젝트 수입, 대분류를 잃은 줄은 마지막 대분류", () => {
    expect(place("26-2 비정규 프로젝트", null)).toEqual(["project", true]);
    expect(place("후원금", "지워진-대분류")).toEqual(["other", false]);
  });
});
