import { describe, expect, it } from "vitest";
import {
  autoPageName,
  emptyProjectForm,
  filterOptions,
  matchesQuery,
  projectFormProblems,
  sortPeople,
  toCreateProjectPayload,
} from "./projectForm";

describe("matchesQuery (사람 고르기 검색)", () => {
  it("matches whole syllables, 초성, mixed and the syllable still being typed", () => {
    for (const q of ["김주", "주형", "ㄱㅈㅎ", "김ㅈ", "김주혀", "김줗", "주", "KIM"]) expect(matchesQuery(q === "KIM" ? "Kim 주형" : "김주형", q)).toBe(true);
    expect(matchesQuery("김준", "김주")).toBe(true); // 받침 전
    expect(matchesQuery("김주형", "박")).toBe(false);
    expect(matchesQuery("김주형", "ㅂ")).toBe(false);
    expect(matchesQuery("김주형", "")).toBe(true);
  });

  it("filters by name or cohort hint and hides already chosen people", () => {
    const options = [
      { value: "a", label: "김주형", hint: "12기" },
      { value: "b", label: "박서연", hint: "13기" },
      { value: "c", label: "김민지", hint: "13기" },
    ];
    expect(filterOptions(options, "김", []).map((o) => o.value)).toEqual(["a", "c"]);
    expect(filterOptions(options, "13", ["b"]).map((o) => o.value)).toEqual(["c"]);
  });

  it("puts the exact name above names that only match before the last 받침", () => {
    const options = [
      { value: "jun", label: "김민준", hint: "18기" },
      { value: "ju", label: "김민주", hint: "15기" },
      { value: "juhee", label: "김민주희", hint: "17기" },
    ];
    expect(filterOptions(options, "김민주", []).map((o) => o.value)).toEqual(["ju", "juhee", "jun"]);
    expect(filterOptions(options, "김민", []).map((o) => o.value)).toEqual(["jun", "ju", "juhee"]);
  });

  it("puts the latest cohort first", () => {
    expect(sortPeople([{ name: "나", cohort: 11 }, { name: "다", cohort: 13 }, { name: "가", cohort: 13 }]).map((p) => p.name)).toEqual(["가", "다", "나"]);
  });
});

describe("만들기 폼 → 서버 본문", () => {
  const filled = { ...emptyProjectForm("c-1", "2026-4"), title: " 한 줄 ", nameEn: " Theta One ", industry: ["핀테크"], pmIds: ["p1"] };

  it("builds the same payload shape for both entry points", () => {
    expect(toCreateProjectPayload({ ...filled, pageName: " ", summary: "", resultUrl: "https://x.io" })).toEqual({
      company: { id: "c-1" },
      nameEn: "Theta One",
      pageName: undefined,
      title: "한 줄",
      year: 2026,
      quarter: 4,
      side: false,
      status: "in_progress",
      summary: undefined,
      resultUrl: "https://x.io",
      technology: [],
      industry: ["핀테크"],
      pmIds: ["p1"],
      memberIds: [],
    });
  });

  it("removes from the company only the 산업 분류 taken out of its defaults", () => {
    const company = { ...filled, companyIndustry: ["금융", "커머스"] };
    expect(toCreateProjectPayload({ ...company, industry: ["금융", "AI"] })).toMatchObject({ industry: ["금융", "AI"], industryRemoved: ["커머스"] });
    expect(toCreateProjectPayload({ ...company, industry: ["금융", "커머스"] })).not.toHaveProperty("industryRemoved");
  });

  it("sends a new company by name and keeps the won-outreach source", () => {
    expect(
      toCreateProjectPayload({ ...filled, company: "new: 알파 ", companyDescription: "핀테크 스타트업", sourceOutreachId: "o-1", expectedSourceOutreachVersion: 3 }),
    ).toMatchObject({ company: { name: "알파", description: "핀테크 스타트업" }, sourceOutreachId: "o-1", expectedSourceOutreachVersion: 3 });
  });

  it("lists missing or invalid fields", () => {
    expect(projectFormProblems(emptyProjectForm("", "2026-4")).map((p) => p.field)).toEqual(["company", "nameEn", "title"]);
    for (const nameEn of ["세타원", " ", "Theta 원"]) expect(projectFormProblems({ ...filled, nameEn }).map((p) => p.field)).toEqual(["nameEn"]);
    expect(projectFormProblems({ ...filled, company: "new: ", resultUrl: "javascript:alert(1)" }).map((p) => p.field)).toEqual([
      "company",
      "resultUrl",
    ]);
    expect(projectFormProblems(filled)).toEqual([]);
  });

  it("previews the Notion page name like the server", () => {
    expect(autoPageName("알파", "2026-4", true)).toBe("알파 (26.4Q-S)");
  });
});
