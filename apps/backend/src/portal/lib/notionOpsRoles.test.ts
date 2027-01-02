import { describe, expect, it } from "vitest";
import { opsRolesFromNotion, opsRolesToNotion, pastOpsRoles, sameOpsRoles } from "./notionOpsRoles";

describe("노션 직책·소속팀 ↔ 운영팀 직책", () => {
  it("노션 값을 옮긴다(짝 없는 NUT는 무시)", () => {
    expect(opsRolesFromNotion("총무 / 내부운영팀장", ["NUT", "EDU", "DH"])).toEqual([
      "treasurer",
      "external_member",
      "edu_member",
    ]);
    expect(opsRolesFromNotion(null, [])).toEqual([]);
  });

  it("팀장의 자기 팀은 노션 소속팀에만 둔다", () => {
    expect(opsRolesFromNotion("교육팀장", ["HR", "EDU"])).toEqual(["edu_lead", "hr_member"]);
    expect(opsRolesToNotion(["edu_lead", "hr_member"], [])).toEqual({ position: "교육팀장", teams: ["HR", "EDU"] });
    expect(sameOpsRoles(["hr_lead", "hr_member"], ["hr_lead"])).toBe(true);
  });

  it("노션으로 쓸 때 짝 없는 소속팀은 남긴다", () => {
    expect(opsRolesToNotion(["hr_lead"], ["기타", "PR"])).toEqual({ position: "HR팀장", teams: ["기타", "HR"] });
    expect(opsRolesToNotion([], ["DH"])).toEqual({ position: null, teams: [] });
  });

  it("회장·부회장·총무는 NUT 팀이다", () => {
    expect(opsRolesToNotion(["president", "pr_member"], [])).toEqual({ position: "회장", teams: ["NUT", "PR"] });
    expect(opsRolesToNotion(["treasurer"], ["NUT"])).toEqual({ position: "총무 / 내부운영팀장", teams: ["NUT"] });
    expect(opsRolesToNotion(["hr_lead"], ["NUT"])).toEqual({ position: "HR팀장", teams: ["HR"] });
  });

  it("왕복하면 그대로다", () => {
    const roles = opsRolesFromNotion("교육팀장", ["EDU", "PR"]);
    const back = opsRolesToNotion(roles, []);
    expect(opsRolesFromNotion(back.position, back.teams)).toEqual(roles);
  });

  it("순서와 무관하게 비교한다", () => {
    expect(sameOpsRoles(["pr_member", "president"], ["president", "pr_member"])).toBe(true);
    expect(sameOpsRoles(["pr_member"], ["pr_member", "hr_member"])).toBe(false);
  });
});

describe("노션 직책 이력", () => {
  it("회원의 이력을 찾고, 이력이 있는 미가입자만 따로 준다", () => {
    const person = (id: string, position: string | null, team: string[] = []) => ({ notionPageId: id, name: id, cohort: 3, position, team, profileImageUrl: null });
    const past = pastOpsRoles([person("a-1", "회장"), person("b-2", "회장", ["PR"]), person("c-3", null)], ["a1"]);
    expect(past.of("a1")).toEqual(["president"]);
    expect(past.of("x")).toEqual([]);
    expect(past.unregistered).toEqual([{ personId: "b-2", displayName: "b-2", cohort: "3", photo: null, pastRoles: ["president", "pr_member"] }]);
  });
});
