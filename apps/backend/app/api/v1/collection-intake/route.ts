import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { withIdempotency } from "@/dh/lib/idempotency";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// 파이프라인 수도꼭지: 수집(paused)·자동 제외·조사(보류, 하루 한도). 바꿀 것만 보낸다.
const patchBody = z
  .object({
    expectedVersion: z.number().int().positive(),
    paused: z.boolean().optional(),
    exclusionPaused: z.boolean().optional(),
    researchPaused: z.boolean().optional(),
    researchDailyLimit: z.number().int().min(0).max(10_000).nullable().optional(),
  })
  .strict();

function serializeIntake(row: {
  paused: boolean;
  exclusionPaused: boolean;
  researchPaused: boolean;
  researchDailyLimit: number | null;
  version: number;
  changedAt: Date;
  changedBy: { id: string; displayName: string } | null;
}) {
  return {
    paused: row.paused,
    exclusionPaused: row.exclusionPaused,
    researchPaused: row.researchPaused,
    researchDailyLimit: row.researchDailyLimit,
    version: row.version,
    changedAt: row.changedAt.toISOString(),
    changedBy: row.changedBy
      ? { id: row.changedBy.id, name: row.changedBy.displayName }
      : null,
  };
}

export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  const row = await prisma.collectionIntakeControl.findUnique({
    where: { id: "dh" },
    include: { changedBy: true },
  });
  if (!row) throw new ApiError("SERVICE_UNAVAILABLE", "수집 설정을 찾지 못했습니다. 마이그레이션을 확인하세요.");
  return { body: { data: serializeIntake(row) } };
});

export const PATCH = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const parsed = patchBody.safeParse(await req.json());
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "수집 설정 요청이 올바르지 않습니다.");
  return withIdempotency(req, member, "/collection-intake", parsed.data, async (tx) => {
    const changed = await tx.collectionIntakeControl.updateMany({
      where: { id: "dh", version: parsed.data.expectedVersion },
      data: {
        paused: parsed.data.paused,
        exclusionPaused: parsed.data.exclusionPaused,
        researchPaused: parsed.data.researchPaused,
        researchDailyLimit: parsed.data.researchDailyLimit,
        version: { increment: 1 },
        changedById: member.id,
        changedAt: new Date(),
      },
    });
    if (!changed.count) throw new ApiError("VERSION_CONFLICT", "수집 설정이 변경됐습니다. 다시 조회하세요.");
    const row = await tx.collectionIntakeControl.findUniqueOrThrow({
      where: { id: "dh" },
      include: { changedBy: true },
    });
    return { status: 200, body: { data: serializeIntake(row) } };
  });
});
