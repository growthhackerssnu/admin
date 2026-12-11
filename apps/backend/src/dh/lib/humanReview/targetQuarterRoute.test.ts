import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  member: { id: "member-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] } as Record<string, unknown>,
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));

import { POST } from "../../../../app/api/v1/target-quarters/route";
import { isExternalLead } from "./access";

describe("분기 추가는 팀장·관리자만", () => {
  it("대외협력 팀원은 POST /target-quarters가 막힌다", async () => {
    const req = new NextRequest("https://api.example.test/api/v1/target-quarters", {
      method: "POST",
      body: JSON.stringify({ year: 2027, quarter: 1 }),
    });
    await expect(POST(req, { params: {} })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("isExternalLead: 관리자와 활동 중인 대외협력 팀장만", () => {
    const lead = [{ opsRole: "external_lead" }];
    expect(isExternalLead({ id: "a", role: "admin", opsRoles: [] } as never)).toBe(true);
    expect(isExternalLead({ id: "b", role: "acting", opsRoles: lead } as never)).toBe(true);
    expect(isExternalLead({ id: "c", role: "alumni", opsRoles: lead } as never)).toBe(false);
    expect(isExternalLead({ id: "d", role: "acting", opsRoles: [{ opsRole: "external_member" }] } as never)).toBe(false);
  });
});
