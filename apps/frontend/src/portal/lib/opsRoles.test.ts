import { describe, expect, it } from "vitest";
import { compareByOpsRank, compareMembersDefault, opsRolesFromDraft, shownRoles } from "./opsRoles";

describe("opsRolesFromDraft", () => {
  it("직책은 그 사람 기수로, 팀원은 기수 없이, 표시 순서대로", () => {
    expect(
      opsRolesFromDraft({ office: "president", teams: ["pr_member", "hr_member"] }, "19"),
    ).toEqual([
      { opsRole: "president", cohort: 19 },
      { opsRole: "hr_member", cohort: null },
      { opsRole: "pr_member", cohort: null },
    ]);
    expect(opsRolesFromDraft({ office: "treasurer", teams: [] }, null)).toEqual([
      { opsRole: "treasurer", cohort: null },
    ]);
  });
});

describe("compareByOpsRank", () => {
  it("회장 → 부회장 → 팀원 → 미지정, 같은 직책은 최근 기수부터", () => {
    const m = (name: string, cohort: string, roles: string[]) => ({
      name,
      cohort,
      opsRoles: roles.map((opsRole) => ({ opsRole, cohort: null })) as never[],
    });
    const members = [
      m("팀원", "20", ["pr_member"]),
      m("없음", "20", []),
      m("19기 회장", "19", ["president"]),
      m("부회장", "20", ["hr_member", "vice_president"]),
      m("20기 회장", "20", ["president"]),
    ];
    expect(members.sort(compareByOpsRank).map((x) => x.name)).toEqual([
      "20기 회장",
      "19기 회장",
      "부회장",
      "팀원",
      "없음",
    ]);
  });
});

describe("compareMembersDefault", () => {
  it("최근 기수부터(기수 없으면 맨 뒤), 같은 기수는 홈페이지 임원 순 → 팀원 → 미지정 → 이름순", () => {
    const m = (displayName: string, cohort: string | null, roles: string[]) => ({
      displayName,
      cohort,
      opsRoles: roles.map((opsRole) => ({ opsRole, cohort: null })) as never[],
    });
    const members = [
      m("기수없음", null, ["president"]),
      m("19기 회장", "19", ["president"]),
      m("하팀원", "20", ["pr_member"]),
      m("가팀원", "20", ["hr_member"]),
      m("미지정", "20", []),
      m("PR팀장", "20", ["pr_lead"]),
      m("교육팀장", "20", ["edu_member", "edu_lead"]),
      m("회장", "20", ["president"]),
      m("총무", "20", ["treasurer"]),
    ];
    expect(members.sort(compareMembersDefault).map((x) => x.displayName)).toEqual([
      "회장",
      "총무",
      "교육팀장",
      "PR팀장",
      "가팀원",
      "하팀원",
      "미지정",
      "19기 회장",
      "기수없음",
    ]);
  });
});

describe("shownRoles", () => {
  it("uses live roles for acting members and Notion history for everyone else", () => {
    const base = { cohort: "15", opsRoles: [{ opsRole: "pr_member" as const, cohort: null }], pastRoles: ["president" as const, "pr_member" as const] };
    expect(shownRoles({ ...base, role: "acting" })).toEqual(base.opsRoles);
    expect(shownRoles({ ...base, role: "alumni" })).toEqual([{ opsRole: "president", cohort: 15 }, { opsRole: "pr_member", cohort: null }]);
  });
});
