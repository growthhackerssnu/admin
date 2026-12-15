import { describe, expect, it, vi } from "vitest";
import type { OpsRole } from "@/generated/prisma";
import { applyViewAs, cohortAlumniTargets, currentOpsRoles, opsRolesForRequest, waitingRoleMessage, hasOpsRole, nextTeams, OFFICE_ROLES, opsRoleTitle, sortOpsRoles, TEAM_ROLES } from "./opsRoles";
import { bulkRoleChangeSchema } from "./validation/admin";

// 특정 회원으로 보기(applyViewAs "member:<id>")가 읽는 회원 세 명.
const PEOPLE: Record<string, unknown> = {
  m1: { id: "m1", role: "acting", active: true, displayName: "PR 팀장", opsRoles: [{ opsRole: "pr_lead" }] },
  m2: { id: "m2", role: "admin", active: true, displayName: "다른 관리자", opsRoles: [] },
  m3: { id: "m3", role: "alumni", active: false, displayName: "비활성", opsRoles: [] },
};
vi.mock("@/lib/prisma", () => ({
  prisma: { member: { findUnique: async ({ where }: { where: { id: string } }) => PEOPLE[where.id] ?? null } },
}));
const { canReviewEditRequests } = await import("@/hr/lib/auth");

const member = (role: "admin" | "acting" | "alumni", ...opsRoles: OpsRole[]) =>
  ({ role, opsRoles: opsRoles.map((opsRole) => ({ opsRole })) }) as unknown as Parameters<typeof canReviewEditRequests>[0];

describe("운영팀 직책", () => {
  it("나눈다: 직책(임원·팀장)과 팀원", () => {
    expect(OFFICE_ROLES).toEqual(["president", "vice_president", "treasurer", "external_lead", "hr_lead", "pr_lead", "edu_lead"]);
    expect(TEAM_ROLES).toEqual(["external_member", "hr_member", "pr_member", "edu_member"]);
  });

  it("finds a role among several (총무이면서 대외협력·에듀 팀원)", () => {
    const m = member("acting", "treasurer", "external_member", "edu_member");
    expect(hasOpsRole(m, "treasurer")).toBe(true);
    expect(hasOpsRole(m, "external_lead", "external_member")).toBe(true);
    expect(hasOpsRole(m, "president")).toBe(false);
  });

  it("titles an office with its 기수 and sorts offices before teams", () => {
    expect(opsRoleTitle({ opsRole: "president", cohort: 20 })).toBe("20기 회장");
    expect(opsRoleTitle({ opsRole: "pr_member", cohort: null })).toBe("PR 팀원");
    expect(sortOpsRoles([{ opsRole: "pr_member" }, { opsRole: "president" }]).map((r) => r.opsRole)).toEqual([
      "president",
      "pr_member",
    ]);
  });
});

describe("팀원 바꾸기", () => {
  const 총무 = [{ opsRole: "treasurer" }, { opsRole: "external_member" }] as { opsRole: OpsRole }[];

  it("keeps teams a bulk edit didn't touch (여럿을 골라 에듀 팀원을 넣어도 대외협력은 남는다)", () => {
    expect(nextTeams(총무, undefined, ["edu_member"], [])).toEqual(["external_member", "edu_member"]);
  });

  it("removes only the teams that were unticked", () => {
    expect(nextTeams(총무, undefined, [], ["external_member"])).toEqual([]);
  });

  it("replaces the whole list for a single-member edit", () => {
    expect(nextTeams(총무, ["pr_member"], [], [])).toEqual(["pr_member"]);
  });
});

describe("승인 큐 권한", () => {
  it("lets admin and every PR team member review", () => {
    expect(canReviewEditRequests(member("admin"))).toBe(true);
    expect(canReviewEditRequests(member("acting", "pr_lead"))).toBe(true);
    expect(canReviewEditRequests(member("acting", "president", "pr_member"))).toBe(true);
  });

  it("keeps everyone else out", () => {
    expect(canReviewEditRequests(member("acting", "hr_lead", "external_member"))).toBe(false);
    expect(canReviewEditRequests(member("alumni"))).toBe(false);
  });
});

describe("PATCH /admin/members/role 입력", () => {
  it("accepts one office plus several teams", () => {
    const parsed = bulkRoleChangeSchema.safeParse({
      memberIds: ["m1"],
      role: "acting",
      office: "treasurer",
      teams: ["external_member", "edu_member"],
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a bulk team change that keeps everyone's office (office omitted)", () => {
    const parsed = bulkRoleChangeSchema.safeParse({ memberIds: ["m1", "m2"], role: "acting", addTeams: ["pr_member"] });
    expect(parsed.success && parsed.data.role === "acting" && parsed.data.office).toBeUndefined();
  });

  it("rejects a team given as the office, an office given as a team, and duplicate teams", () => {
    const base = { memberIds: ["m1"], role: "acting", teams: [] };
    expect(bulkRoleChangeSchema.safeParse({ ...base, office: "pr_member" }).success).toBe(false);
    expect(bulkRoleChangeSchema.safeParse({ ...base, teams: ["president"] }).success).toBe(false);
    expect(bulkRoleChangeSchema.safeParse({ ...base, teams: ["pr_member", "pr_member"] }).success).toBe(false);
  });

  it("alumni takes either memberIds or a cohort, not both or neither", () => {
    expect(bulkRoleChangeSchema.safeParse({ role: "alumni", cohort: 19 }).success).toBe(true);
    expect(bulkRoleChangeSchema.safeParse({ role: "alumni", memberIds: ["m1"] }).success).toBe(true);
    expect(bulkRoleChangeSchema.safeParse({ role: "alumni", memberIds: ["m1"], cohort: 19 }).success).toBe(false);
    expect(bulkRoleChangeSchema.safeParse({ role: "alumni" }).success).toBe(false);
    expect(bulkRoleChangeSchema.safeParse({ role: "alumni", cohort: "19" }).success).toBe(false);
    expect(bulkRoleChangeSchema.safeParse({ role: "acting", cohort: 19, addTeams: [] }).success).toBe(false);
  });
});

describe("기수 단위 alumni 전환 대상", () => {
  const acting = [
    { id: "a19", cohort: 19, active: true },
    { id: "b19", cohort: 19, active: false },
    { id: "c20", cohort: 20, active: true },
    { id: "x", cohort: null, active: true },
  ];

  it("picks every acting member of the cohort, inactive too, and nobody with an unknown cohort", () => {
    expect(cohortAlumniTargets(acting, 19)).toEqual(["a19", "b19"]);
  });

  it("refuses a cohort with no acting members", () => {
    expect(() => cohortAlumniTargets(acting, 18)).toThrow("18기에 acting인 회원이 없습니다.");
  });

  it("refuses the only acting cohort (unknown-cohort or inactive members of another cohort don't count)", () => {
    expect(() => cohortAlumniTargets(acting, 20)).not.toThrow();
    const lastCohort = [...acting.filter((m) => m.id !== "c20"), { id: "d20", cohort: 20, active: false }];
    expect(() => cohortAlumniTargets(lastCohort, 19)).toThrow("유일한 acting 기수");
  });
});

describe("applyViewAs", () => {
  const admin = { id: "a", role: "admin", master: true, opsRoles: [] } as unknown as Parameters<typeof applyViewAs>[0];
  it("turns admin into the chosen role and ops roles", async () => {
    const treasurer = (await applyViewAs(admin, "acting:treasurer,pr_member"))!;
    expect(treasurer.role).toBe("acting");
    expect(hasOpsRole(treasurer, "treasurer")).toBe(true);
    expect(hasOpsRole(treasurer, "pr_member")).toBe(true);
    expect((await applyViewAs(admin, "alumni"))!.opsRoles).toEqual([]);
  });
  it("rejects unknown roles, admin, and ops roles on alumni", async () => {
    expect(await applyViewAs(admin, "admin")).toBeNull();
    expect(await applyViewAs(admin, "acting:king")).toBeNull();
    expect(await applyViewAs(admin, "alumni:treasurer")).toBeNull();
  });
  it("becomes a chosen active non-admin member, with their own ops roles", async () => {
    const pr = (await applyViewAs(admin, "member:m1"))!;
    expect(pr.id).toBe("m1");
    expect(pr.role).toBe("acting");
    expect(hasOpsRole(pr, "pr_lead")).toBe(true);
    expect(await applyViewAs(admin, "member:m2")).toBeNull();
    expect(await applyViewAs(admin, "member:m3")).toBeNull();
    expect(await applyViewAs(admin, "member:nobody")).toBeNull();
  });
  it("lets only the master account view as a specific member", async () => {
    expect(await applyViewAs({ ...admin, master: false }, "member:m1")).toBeNull();
    expect((await applyViewAs({ ...admin, master: false }, "acting"))!.role).toBe("acting");
  });
});

describe("다음 기수 직책(인수인계 전)", () => {
  const roles = [
    { opsRole: "external_lead" as const, cohort: 19 },
    { opsRole: "president" as const, cohort: 20 },
    { opsRole: "pr_member" as const, cohort: null },
  ];
  it("운영 기수 직책과 기수 모르는 직책만 남긴다", () => {
    expect(currentOpsRoles(roles, 19).map((r) => r.opsRole)).toEqual(["external_lead", "pr_member"]);
  });
  it("거절 메시지에 인수인계 뒤부터 작동한다고 붙인다", () => {
    expect(waitingRoleMessage({ waitingOpsRoles: [{ cohort: 20 }] }, "권한이 없습니다.")).toBe("권한이 없습니다. (20기 직책은 인수인계 뒤부터 작동해요.)");
    expect(waitingRoleMessage({ waitingOpsRoles: [] }, "권한이 없습니다.")).toBeNull();
    expect(waitingRoleMessage(null, "권한이 없습니다.")).toBeNull();
  });
  it("보기 요청은 직책을 거르지 않는다", async () => {
    const member = { opsRoles: roles };
    expect(await opsRolesForRequest(new Request("http://x", { method: "GET" }), member)).toBe(member);
  });
});
