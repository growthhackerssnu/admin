import { describe, expect, it, vi } from "vitest";
import type { Member, OpsRole, Prisma } from "@/generated/prisma";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { assignmentPreview, validateAssignmentInput } from "./assignment";

// 배정 순서는 분기 회고 가중치로 정한다(insights.ts). 여기서는 받은 순서를 그대로 둔다.
const rank = vi.hoisted(() => ({ fn: vi.fn(async <T,>(rows: T[]) => rows) }));
vi.mock("./insights", () => ({ rankForAssignment: rank.fn }));
import { requireExternalLead } from "./access";

const input = {
  workStartsOn: "2026-10-02",
  workEndsOn: "2026-10-09",
  memberIds: ["member-a", "member-b", "member-c"],
  perMemberCount: 2,
};

describe("fixed review assignment", () => {
  it("allocates an equal fixed count in queue order", async () => {
    const rows = Array.from({ length: 8 }, (_, index) => ({
      id: `candidate-${index + 1}`,
      createdAt: new Date(2026, 9, index + 1),
      company: { name: `기업 ${index + 1}`, industryCodes: [], product: null },
      originCollectedCompany: null,
    }));
    const findMany = vi.fn().mockResolvedValue(rows);
    const tx = {
      member: { findMany: vi.fn().mockResolvedValue(input.memberIds.map((id) => ({ id }))) },
      candidate: { findMany },
    } as unknown as Prisma.TransactionClient;

    const preview = await assignmentPreview(tx, input);

    expect(preview.eligibleCount).toBe(8);
    expect(preview.memberIds).toEqual(input.memberIds);
    expect(preview.selectedCount).toBe(6);
    expect(preview.items.map((item) => item.memberId)).toEqual([
      "member-a", "member-b", "member-c", "member-a", "member-b", "member-c",
    ]);
    expect(preview.items.map((item) => item.candidateId)).toEqual(rows.slice(0, 6).map((row) => row.id));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  });

  it("takes candidates in the recommended order", async () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      id: `candidate-${index + 1}`,
      createdAt: new Date(2026, 9, index + 1),
      company: { name: `기업 ${index + 1}`, industryCodes: [], product: null },
      originCollectedCompany: null,
    }));
    rank.fn.mockImplementationOnce(async <T,>(r: T[]) => [...r].reverse());
    const tx = {
      member: { findMany: vi.fn().mockResolvedValue(input.memberIds.map((id) => ({ id }))) },
      candidate: { findMany: vi.fn().mockResolvedValue(rows) },
    } as unknown as Prisma.TransactionClient;
    const preview = await assignmentPreview(tx, input);
    expect(preview.items.map((item) => item.candidateId)).toEqual(rows.map((r) => r.id).reverse());
  });

  it("rejects invalid dates and duplicate members", () => {
    expect(() => validateAssignmentInput({ ...input, workStartsOn: "2026-02-30" })).toThrow();
    expect(() => validateAssignmentInput({ ...input, workEndsOn: "2026-10-01" })).toThrow();
    expect(() => validateAssignmentInput({ ...input, memberIds: ["member-a", "member-a"] })).toThrow();
  });

  it("does not make a partial allocation when the queue is too small", async () => {
    const tx = {
      member: { findMany: vi.fn().mockResolvedValue(input.memberIds.map((id) => ({ id }))) },
      candidate: {
        findMany: vi.fn().mockResolvedValue(Array.from({ length: 5 }, (_, index) => ({
          id: `candidate-${index + 1}`, createdAt: new Date(), company: { name: `기업 ${index + 1}`, industryCodes: [], product: null }, originCollectedCompany: null,
        }))),
      },
    } as unknown as Prisma.TransactionClient;

    await expect(assignmentPreview(tx, input)).rejects.toMatchObject({ code: "INSUFFICIENT_CANDIDATES" });
  });

  it("allows assignment changes only for an acting external lead or admin", () => {
    const member = (role: Member["role"], opsRole: OpsRole | null) =>
      ({ id: "m-1", role, opsRoles: opsRole ? [{ opsRole }] : [] }) as unknown as MemberWithOpsRoles;
    expect(() => requireExternalLead(member("acting", "external_lead"))).not.toThrow();
    expect(() => requireExternalLead(member("admin", null))).not.toThrow();
    expect(() => requireExternalLead(member("acting", "external_member"))).toThrow();
    expect(() => requireExternalLead(member("alumni", "external_lead"))).toThrow();
  });
});
