import { describe, expect, it } from "vitest";
import {
  assertContractProject,
  assertTeamProject,
  contractStatusFor,
  contractTypeFor,
  enrich,
  periodQuarters,
  suggestions,
  teamTermFor,
} from "./contractProjects";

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
    expect(contractTypeFor(4, "26-4Q", "인포시즈 (26.4Q-S)")).toBe("side");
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
      draft: { name: "가나 · 추천 모델", type: "side", status: "done", memberCount: 1, personal: true, pastProjectId: "p1" },
    });
    expect(second).toMatchObject({ label: "26-4Q", contractId: "c1", draft: null, memberCount: null });
    // 법인화 전(26-3Q까지)만 개인 계약이 기본이다.
    expect(suggestions(projects, [])[1]?.draft?.personal).toBe(false);
  });

  it("팀 지원비를 프로젝트에 이어 보여주고, 없는 프로젝트엔 팀 초안(이름·학기)을 낸다", () => {
    const [first, second] = suggestions(projects, [], [
      { id: "t1", pastProjectId: "p1" },
      { id: "ops", pastProjectId: null },
    ]);
    expect(first).toMatchObject({ teamId: "t1", team: { name: "가나 · 추천 모델", term: "summer" } });
    expect(second).toMatchObject({ teamId: null, team: { name: "다라 · 대시보드", term: "regular" } });
  });
});

describe("프로젝트 연결 규칙", () => {
  it("새 금액(계약)은 프로젝트 없이 만들 수 없다", () => {
    expect(() => assertContractProject(true, undefined)).toThrow("프로젝트를 먼저 고르세요");
    expect(() => assertContractProject(true, null)).toThrow("프로젝트를 먼저 고르세요");
    expect(() => assertContractProject(true, "")).toThrow("프로젝트를 먼저 고르세요");
    expect(() => assertContractProject(true, "p1")).not.toThrow();
  });

  it("이은 금액은 연결을 풀 수 없지만, 예전 행은 연결 없이도 고칠 수 있고 나중에 이을 수 있다", () => {
    expect(() => assertContractProject(false, null)).toThrow("풀 수 없습니다");
    expect(() => assertContractProject(false, undefined)).not.toThrow();
    expect(() => assertContractProject(false, "p2")).not.toThrow();
  });

  it("운영팀 지원비는 프로젝트에 잇지 않는다", () => {
    expect(() => assertTeamProject("team", "p1")).toThrow("운영팀");
    expect(() => assertTeamProject("team", null)).not.toThrow();
    expect(() => assertTeamProject("project", "p1")).not.toThrow();
  });

  it("팀 학기: 1·3Q 방학, 2·4Q 정규", () => {
    expect([1, 2, 3, 4].map(teamTermFor)).toEqual(["summer", "regular", "summer", "regular"]);
  });
});
