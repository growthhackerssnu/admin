import { describe, expect, it } from "vitest";
import { rankedCategories, stripPeriod, suggestCategories, suggestTeams, withSuggested } from "./suggest";
import type { FinanceOverview } from "./types";

const node = (id: string, name: string) => ({ id, name, kind: "expense", parentId: null });
const data = {
  budgetTree: [node("mt", "리크루팅 MT 지원비"), node("team", "26-2 정규 프로젝트 팀 지원비"), node("tech", "26-2 정규 프로젝트 기술 지원비"), node("dh", "대외협력팀 지원비")],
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
    expect(withSuggested(options, [{ value: "b", label: "B" }])).toEqual([
      { label: "추천", title: "추천", options: [{ value: "b", label: "B" }] },
      { label: "전체", title: "전체", options: [{ value: "a", label: "A" }] },
    ]);
  });
  it("항목 목록은 이 반기에 자주 쓴 항목부터, 같으면 예산 순서", () => {
    expect(rankedCategories(data, "expense").map((o) => o.value)).toEqual(["mt", "team", "tech", "dh"]);
    const more = { ...data, ledger: [...data.ledger, { id: "2", type: "expense", budgetNodeId: "tech" }, { id: "3", type: "expense", budgetNodeId: "tech" }] } as unknown as FinanceOverview;
    expect(rankedCategories(more, "expense").map((o) => o.value)).toEqual(["tech", "mt", "team", "dh"]);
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
