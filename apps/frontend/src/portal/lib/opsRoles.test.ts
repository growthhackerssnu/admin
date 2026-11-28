import { describe, expect, it } from "vitest";
import { compareByOpsRank, opsRolesFromDraft } from "./opsRoles";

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
