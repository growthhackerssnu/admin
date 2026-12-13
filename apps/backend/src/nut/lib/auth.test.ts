import { describe, expect, it } from "vitest";
import type { OpsRole } from "@/generated/prisma";
import { financeAccess } from "./apiHandler";
import { canSeeTax } from "./auth";

const member = (role: "admin" | "acting", ...roles: OpsRole[]) =>
  ({ role, opsRoles: roles.map((opsRole) => ({ opsRole })) }) as unknown as Parameters<typeof canSeeTax>[0];

describe("NUT finance access", () => {
  it("lets only admin and ops-role acting read finance; edits stay admin·treasurer", () => {
    expect(financeAccess.allow(member("acting"), "GET")).toBe(false); // 에듀세션 준회원: 출석체크만
    expect(financeAccess.allow(member("acting", "edu_member"), "GET")).toBe(true);
    expect(financeAccess.allow(member("admin"), "GET")).toBe(true);
    expect(financeAccess.allow(member("acting", "president"), "POST")).toBe(false);
    expect(financeAccess.allow(member("acting", "treasurer"), "POST")).toBe(true);
  });

  it("shows tax only to admin, president, vice president, treasurer", () => {
    expect(canSeeTax(member("admin"))).toBe(true);
    for (const r of ["president", "vice_president", "treasurer"] as const) expect(canSeeTax(member("acting", r))).toBe(true);
    expect(canSeeTax(member("acting", "hr_lead"))).toBe(false);
    expect(canSeeTax(member("acting"))).toBe(false);
  });
});
