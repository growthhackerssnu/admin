import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireReviewOwner } from "@/dh/lib/humanReview/access";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// POST /review-candidates/:id/unassign — 나(또는 팀장)에게 배정된 후보를 미배정 큐로 돌려놓는다.
//   · 메시지 업무가 없으면(검토 전·검토 중): 검토 전으로 되돌린다(예전과 같음).
//   · 검토를 마치고 메시지를 준비했지만 아직 안 보냈으면(발송 준비 등): 준비한 업무는 그대로 두고 담당자만 비운다.
//     returnedAt을 찍어 다음 배정 때 가장 먼저 나가고, 새 담당자가 업무를 넘겨받는다. 예약 발송은 취소한다.
const input = z.object({ expectedRevision: z.number().int().positive() }).strict();

export const POST = withListupApiHandler<{ candidateId: string }>(async (req, { member, params }) => {
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "요청이 올바르지 않습니다.");
  const candidate = await prisma.candidate.findUnique({
    where: { id: params.candidateId },
    select: {
      reviewOwnerId: true,
      reviewStatus: true,
      originCollectedCompanyId: true,
      outreaches: { select: { id: true, _count: { select: { sentMessages: true } } } },
    },
  });
  if (!candidate?.originCollectedCompanyId) throw new ApiError("NOT_FOUND", "검토 후보를 찾지 못했습니다.");
  if (!candidate.reviewOwnerId) throw new ApiError("STATE_CONFLICT", "이미 미배정 상태입니다.");
  requireReviewOwner(member, candidate.reviewOwnerId);
  const prepared = candidate.outreaches.length > 0 || !["unreviewed", "reviewing"].includes(candidate.reviewStatus ?? "unreviewed");
  if (candidate.outreaches.some((o) => o._count.sentMessages))
    throw new ApiError("STATE_CONFLICT", "이미 메시지를 보낸 기업은 돌려놓을 수 없습니다.");
  if (prepared && candidate.reviewStatus !== "approved")
    throw new ApiError("STATE_CONFLICT", "제외로 검토를 끝낸 기업은 돌려놓을 수 없습니다.");
  await prisma.$transaction(async (tx) => {
    const changed = await tx.candidate.updateMany({
      where: { id: params.candidateId, revision: parsed.data.expectedRevision, reviewOwnerId: candidate.reviewOwnerId },
      data: prepared
        ? { reviewOwnerId: null, returnedAt: new Date(), revision: { increment: 1 } }
        : { reviewOwnerId: null, reviewStatus: "unreviewed", revision: { increment: 1 } },
    });
    if (!changed.count) throw new ApiError("REVISION_CONFLICT", "후보가 변경됐습니다. 다시 조회하세요.");
    // 배정 기록(후보마다 하나)을 지워야 다시 배정할 수 있다.
    await tx.reviewAssignmentItem.deleteMany({ where: { candidateId: params.candidateId } });
    if (prepared)
      await tx.dhScheduledSend.deleteMany({ where: { outreachId: { in: candidate.outreaches.map((o) => o.id) }, status: "scheduled" } });
  });
  return { body: { data: { candidateId: params.candidateId, unassigned: true } } };
});
