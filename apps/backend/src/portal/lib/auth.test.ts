import { describe, expect, it } from "vitest";
import { canInviteMembers } from "./auth";

describe("canInviteMembers", () => {
  const m = (role: string, ...roles: string[]) => ({ role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as never;
  it("allows admin, president, vice president, treasurer and the HR lead", () => {
    expect(canInviteMembers(m("admin"))).toBe(true);
    expect(canInviteMembers(m("acting", "president"))).toBe(true);
    expect(canInviteMembers(m("acting", "vice_president"))).toBe(true);
    expect(canInviteMembers(m("acting", "hr_lead"))).toBe(true);
    expect(canInviteMembers(m("acting", "hr_member"))).toBe(false);
    expect(canInviteMembers(m("acting", "treasurer"))).toBe(true);
    expect(canInviteMembers(m("alumni"))).toBe(false);
  });
});
