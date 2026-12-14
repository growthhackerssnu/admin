import { z } from "zod";
import type { Prisma } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { assignableCandidateWhere } from "./access";
import { rankForAssignment } from "./insights";
import { companyLogoSelect, logoDomain } from "@/dh/lib/companyLogo";

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const assignmentInput = z.object({
  workStartsOn: dateText,
  workEndsOn: dateText,
  memberIds: z.array(z.string().min(1)).min(1).max(30),
  perMemberCount: z.number().int().positive().max(100),
}).strict();

export const assignmentConfirmInput = assignmentInput.extend({
  items: z.array(z.object({ candidateId: z.string().min(1), memberId: z.string().min(1) }).strict())
    .min(1).max(3000),
}).strict();

export function validateAssignmentInput(input: z.infer<typeof assignmentInput>) {
  const start = new Date(`${input.workStartsOn}T00:00:00.000Z`);
  const end = new Date(`${input.workEndsOn}T00:00:00.000Z`);
  if (
    Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) ||
    start.toISOString().slice(0, 10) !== input.workStartsOn ||
    end.toISOString().slice(0, 10) !== input.workEndsOn ||
    start > end || new Set(input.memberIds).size !== input.memberIds.length
  ) throw new ApiError("VALIDATION_ERROR", "작업 기간 또는 참여 팀원 목록이 올바르지 않습니다.");
  return { start, end, selectedCount: input.memberIds.length * input.perMemberCount };
}

export async function validateAssignmentMembers(
  tx: Prisma.TransactionClient,
  memberIds: string[],
) {
  const members = await tx.member.findMany({
    where: {
      id: { in: memberIds },
      active: true,
      role: "acting",
      opsRoles: { some: { opsRole: "external_member" } },
    },
    select: { id: true },
  });
  if (members.length !== memberIds.length)
    throw new ApiError("VALIDATION_ERROR", "활성 대외협력 팀원만 배정할 수 있습니다.");
}

export async function assignmentPreview(
  tx: Prisma.TransactionClient,
  input: z.infer<typeof assignmentInput>,
) {
  const { selectedCount } = validateAssignmentInput(input);
  await validateAssignmentMembers(tx, input.memberIds);
  // 배정 순서 = 기업 추천: 분기 회고(insights.ts)에서 답장과 관련 있던 기업 특징이 있는 후보부터, 같으면 먼저 들어온 순.
  const pool = await tx.candidate.findMany({
    where: assignableCandidateWhere(),
    select: {
      id: true,
      createdAt: true,
      returnedAt: true,
      company: { select: { name: true, industryCodes: true, product: true, ...companyLogoSelect } },
      originCollectedCompany: { select: { summary: true, item: { select: { source: { select: { name: true } } } } } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  // 보내기 전 미배정으로 돌린 후보가 맨 앞(돌린 순), 그다음 추천 순.
  const ranked0 = await rankForAssignment(
    pool.map((c) => ({
      ...c,
      facts: {
        source: c.originCollectedCompany?.item.source.name ?? null,
        industryCodes: c.company.industryCodes,
        summary: c.originCollectedCompany?.summary ?? c.company.product ?? "",
      },
    })),
  );
  const ranked = [
    ...ranked0.filter((c) => c.returnedAt).sort((a, b) => +a.returnedAt! - +b.returnedAt!),
    ...ranked0.filter((c) => !c.returnedAt),
  ];
  const eligibleCount = pool.length;
  const rows = ranked.slice(0, selectedCount);
  if (rows.length < selectedCount)
    throw new ApiError("INSUFFICIENT_CANDIDATES", "배정 가능한 기업이 요청한 총량보다 적습니다.", {
      details: { eligibleCount, selectedCount },
    });
  return {
    workStartsOn: input.workStartsOn,
    workEndsOn: input.workEndsOn,
    memberIds: input.memberIds,
    eligibleCount,
    perMemberCount: input.perMemberCount,
    selectedCount,
    items: rows.map((row, index) => ({
      candidateId: row.id,
      companyName: row.company.name,
      companyDomain: logoDomain(row.company),
      memberId: input.memberIds[index % input.memberIds.length],
    })),
  };
}

export function serializeAssignmentBatch(row: {
  id: string;
  workStartsOn: Date;
  workEndsOn: Date;
  snapshotAt: Date;
  eligibleCountAtSnapshot: number;
  perMemberCount: number;
  selectedMemberCount: number;
  createdBy: { id: string; displayName: string };
  items: {
    candidateId: string;
    memberId: string;
    assignedAt: Date;
    candidate: { reviewStatus: string | null };
  }[];
}) {
  return {
    id: row.id,
    workStartsOn: row.workStartsOn.toISOString().slice(0, 10),
    workEndsOn: row.workEndsOn.toISOString().slice(0, 10),
    snapshotAt: row.snapshotAt.toISOString(),
    eligibleCountAtSnapshot: row.eligibleCountAtSnapshot,
    perMemberCount: row.perMemberCount,
    selectedMemberCount: row.selectedMemberCount,
    createdBy: { id: row.createdBy.id, name: row.createdBy.displayName },
    items: row.items.map((item) => ({
      candidateId: item.candidateId,
      memberId: item.memberId,
      assignedAt: item.assignedAt.toISOString(),
      reviewStatus: item.candidate.reviewStatus,
    })),
  };
}
