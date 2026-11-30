import { describe, expect, it } from "vitest";
import { labelSearch, matchRank } from "./shared";

const labels = ["HR팀 지원비", "26-2Q 정규 프로젝트 지원비", "26-3Q 방학 프로젝트 지원비", "2026 회식비", "기술지원비 26-2"];
const search = (query: string) =>
  labels
    .map((label) => ({ label }))
    .filter((option) => labelSearch.filterOption(query, option))
    .sort((a, b) => labelSearch.filterSort(a, b, { searchValue: query }))
    .map((option) => option.label);

describe("NUT 항목 검색", () => {
  it("26-2는 이름으로 찾고 앞에서 맞는 것부터", () => {
    expect(search("26-2")).toEqual(["26-2Q 정규 프로젝트 지원비", "기술지원비 26-2"]);
    expect(search("26.2")).toEqual(search("26-2"));
  });
  it("여러 낱말·띄어쓰기 무시", () => {
    expect(search("정규 지원비")).toEqual(["26-2Q 정규 프로젝트 지원비"]);
    expect(search("hr팀지원")).toEqual(["HR팀 지원비"]);
  });
  it("검색어가 없으면 원래 순서", () => {
    expect(matchRank("아무거나", "")).toBe(0);
    expect(search("")).toEqual(labels);
  });
});
