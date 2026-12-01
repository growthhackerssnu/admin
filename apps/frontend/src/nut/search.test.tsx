import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LabelSelect, NumberInput, labelSearch, matchRank } from "./shared";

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

describe("NUT 입력 칸", () => {
  it("금액은 쉼표를 찍어 보여주고, 고른 항목은 이름으로 보인다", () => {
    const html = renderToStaticMarkup(
      <>
        <NumberInput integer min={0} value={1234567} onChange={() => {}} suffix="원" />
        <LabelSelect value="b" options={[{ label: "추천", options: [{ value: "b", label: "HR팀 지원비" }] }]} onChange={() => {}} />
      </>,
    );
    expect(html).toContain('value="1,234,567"');
    expect(html).toContain("HR팀 지원비");
  });
});
