import { describe, expect, it } from "vitest";
import { contractStatusFor, contractTypeFor, enrich, periodQuarters, suggestions } from "./contractProjects";

describe("periodQuarters", () => {
  it("하반기(7–12월)는 3Q·4Q, 상반기(1–6월)는 1Q·2Q", () => {
    expect(periodQuarters("2026-07-01", "2026-12-31")).toEqual([
      { year: 2026, quarter: 3 },
      { year: 2026, quarter: 4 },
    ]);
    expect(periodQuarters("2026-01-01", "2026-06-30")).toEqual([
      { year: 2026, quarter: 1 },
      { year: 2026, quarter: 2 },
    ]);
  });

  it("회계연도처럼 12월에 시작해도 분기 첫 달로 가른다(지난해 4Q는 빠진다)", () => {
    expect(periodQuarters("2025-12-01", "2026-05-31")).toEqual([
      { year: 2026, quarter: 1 },
      { year: 2026, quarter: 2 },
    ]);
  });
});

describe("contractTypeFor", () => {
  it("2·4Q 정규, 1·3Q 방학, Side는 사이드", () => {
    expect(contractTypeFor(4, "26-4Q", "챗봇")).toBe("regular");
    expect(contractTypeFor(3, "26-3Q", "챗봇")).toBe("vacation");
    expect(contractTypeFor(3, "25-3Q Side", "챗봇")).toBe("side");
    expect(contractTypeFor(2, null, "사이드 프로젝트")).toBe("side");
  });

  it("상태: 완료→완료, 수주→계약, 나머지→진행", () => {
    expect(contractStatusFor("completed")).toBe("done");
    expect(contractStatusFor("won")).toBe("signed");
    expect(contractStatusFor("in_progress")).toBe("active");
    expect(contractStatusFor(null)).toBe("active");
  });
});

describe("suggestions", () => {
  const projects = enrich(
    [
      { id: "p1", notionPageId: "aa-bb", title: "추천 모델", year: 2026, quarter: 3, status: "completed", company: { name: "가나" } },
      { id: "p2", notionPageId: null, title: "대시보드", year: 2026, quarter: 4, status: "in_progress", company: { name: "다라" } },
    ],
    [{ notionPageId: "aabb", quarter: "26-3Q Side", members: [{ notionPageId: "m", name: "김", cohort: 18, isPm: true }] }],
  );

  it("백서에서 분기 표기·인원을 붙이고, 계약 없는 프로젝트만 초안을 낸다", () => {
    const [first, second] = suggestions(projects, [{ id: "c1", pastProjectId: "p2" }, { id: "c0", pastProjectId: null }]);
    expect(first).toMatchObject({
      label: "26-3Q Side",
      contractId: null,
      draft: { name: "가나 · 추천 모델", type: "side", status: "done", memberCount: 1, pastProjectId: "p1" },
    });
    expect(second).toMatchObject({ label: "26-4Q", contractId: "c1", draft: null, memberCount: null });
  });
});
