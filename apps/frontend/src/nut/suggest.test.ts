import { describe, expect, it } from "vitest";
import { groupedCategories, stripPeriod, suggestCategories, suggestTeams, withSuggested } from "./suggest";
import type { FinanceOverview } from "./types";

const node = (id: string, name: string, parentId: string | null = null, order = 1) => ({ id, name, kind: "expense", parentId, order });
const data = {
  budgetTree: [node("mt", "리크루팅 MT 지원비"), node("team", "26-2 정규 프로젝트 팀 지원비"), node("tech", "26-2 정규 프로젝트 기술 지원비"), node("dh", "대외협력팀 지원비")],
  incomeGroups: [],
  incomeLines: [],
  ledger: [{ id: "1", type: "expense", bucket: "리크루팅 MT 지원비", budgetNodeId: "mt", detail: "리크루팅 MT 장보기" }],
  categoryHints: [
    { type: "expense", bucket: "25-2 정규 프로젝트 팀별 지원", detail: "팀지원비 · 코인원" },
    { type: "expense", bucket: "24-2 정규 프로젝트 기술 지원", detail: "기술지원_런드리고(코랩프로)" },
  ],
} as unknown as FinanceOverview;

describe("항목 추천", () => {
  it("기간 꼬리표를 뗀다", () => {
    expect(stripPeriod("24-2 정규 프로젝트 팀별 지원").trim()).toBe("정규 프로젝트 팀별 지원");
    expect(stripPeriod("10기 리크루팅").trim()).toBe("리크루팅");
  });
  it("비슷한 지난 내용·줄임말로 고른다", () => {
    expect(suggestCategories(data, "expense", "팀지원비 · 트이다")[0]?.value).toBe("team");
    expect(suggestCategories(data, "expense", "기술지원_워프(클로드)")[0]?.value).toBe("tech");
    expect(suggestCategories(data, "expense", "리엠 저녁")[0]?.value).toBe("mt");
    expect(suggestCategories(data, "expense", "대협 팀 지원비")[0]?.value).toBe("dh");
  });
  it("내용이 짧으면 추천하지 않고, 추천은 옵션 맨 위로 한 번만", () => {
    expect(suggestCategories(data, "expense", "a")).toEqual([]);
    const options = [{ value: "a", label: "A" }, { value: "b", label: "B" }];
    expect(withSuggested([{ label: "", options }], [{ value: "b", label: "B" }])).toEqual([
      { label: "추천", options: [{ value: "b", label: "B" }] },
      { label: "전체", options: [{ value: "a", label: "A" }] },
    ]);
  });
  it("항목 목록은 예산안 순서대로 대분류로 묶는다(자주 쓴 항목을 올리지 않는다)", () => {
    // 서버는 order만으로 줄 세워 준다: 묶음이 섞여 온다.
    const tree = [node("fixed", "고정지출"), node("g1", "GoDaddy", "fixed"), node("p1", "팀 지원비", "proj"), node("proj", "프로젝트 지원비", null, 2), node("g2", "Slack", "fixed", 2), node("p2", "기술 지원비", "proj", 2)];
    const mixed = { ...data, budgetTree: tree, ledger: [{ id: "1", type: "expense", budgetNodeId: "p2" }] } as unknown as FinanceOverview;
    expect(groupedCategories(mixed, "expense").map((g) => [g.label, g.options.map((o) => o.value)])).toEqual([
      ["고정지출", ["g1", "g2"]],
      ["프로젝트 지원비", ["p1", "p2"]],
    ]);
  });
  it("수입도 대분류 순서대로 묶고, 자동으로 이어진 잔금은 뺀다", () => {
    const incomeGroups = [{ id: "carry", name: "잔금" }, { id: "project", name: "프로젝트 수입" }, { id: "fine", name: "벌금" }];
    const incomeLines = [{ name: "벌금 총계", groupId: "fine" }, { name: "26-2 잔금", carryAuto: true, groupId: "carry" }, { name: "26-2 정규 프로젝트", groupId: "project" }];
    const income = { ...data, incomeGroups, incomeLines, ledger: [{ type: "income", bucket: "옛 이자" }] } as unknown as FinanceOverview;
    expect(groupedCategories(income, "income").map((g) => [g.label, g.options.map((o) => o.value)])).toEqual([
      ["프로젝트 수입", ["26-2 정규 프로젝트"]],
      ["벌금", ["벌금 총계"]],
      ["예산에 없는 수입", ["옛 이자"]],
    ]);
  });
  it("프로젝트·팀 지원비면 팀도 추천한다", () => {
    const team = (id: string, name: string, scope = "project") => ({ id, name, scope, term: "regular" });
    const withTeams = {
      ...data,
      accountingSummaries: [team("t1", "트이다"), team("t2", "코인원"), team("ops", "회장단", "team")],
      ledger: [
        ...data.ledger,
        { id: "4", type: "expense", bucket: "26-2 정규 프로젝트 팀 지원비", detail: "회식", claimant: "김철수", teamId: "t2" },
      ],
    } as unknown as FinanceOverview;
    const bucket = "26-2 정규 프로젝트 팀 지원비";
    expect(suggestTeams(withTeams, bucket, "팀지원비 · 트이다", "김철수").map((o) => o.value)).toEqual(["t1", "t2"]);
    expect(suggestTeams(withTeams, bucket, "택시비", "김철수")[0]?.value).toBe("t2");
    expect(suggestTeams(withTeams, "리크루팅 MT 지원비", "팀지원비 · 트이다", "김철수")).toEqual([]);
  });
});
