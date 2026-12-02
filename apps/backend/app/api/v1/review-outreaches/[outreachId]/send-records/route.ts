import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireReviewOwner } from "@/dh/lib/humanReview/access";
import { withIdempotency } from "@/dh/lib/idempotency";
import { createSentSnapshot, loadSendable, markOutreachSent, sentMessageBody } from "@/dh/lib/humanReview/firstSend";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

const sendInput = z.object({
  expectedVersion: z.number().int().positive(),
  draftRevision: z.number().int().positive(),
  sentAt: z.string().datetime({ offset: true }).optional(),
}).strict();

export const POST = withListupApiHandler<{ outreachId: string }>(async (req, { member, params }) => {
  const parsed = sendInput.safeParse(await req.json());
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "발송 기록 요청이 올바르지 않습니다.");
  const owner = await prisma.outreach.findUnique({
    where: { id: params.outreachId },
    select: { ownerId: true },
  });
  if (!owner) throw new ApiError("NOT_FOUND", "메시지 업무를 찾지 못했습니다.");
  requireReviewOwner(member, owner.ownerId);
  const input = parsed.data;
  const sentAt = input.sentAt ? new Date(input.sentAt) : new Date();
  if (sentAt > new Date()) throw new ApiError("VALIDATION_ERROR", "미래 시각의 발송은 기록할 수 없습니다.");

  return withIdempotency(req, member, `/review-outreaches/${params.outreachId}/send-records`, input, async (tx) => {
    const sendable = await loadSendable(tx, params.outreachId, input);
    await markOutreachSent(tx, sendable, input.expectedVersion, member.id, sentAt);
    const sent = await createSentSnapshot(tx, sendable, member.id, sentAt, "sent");
    // 밖에서 보내고 기록했으면 남은 메일 보내기 예약은 지운다.
    await tx.dhScheduledSend.deleteMany({ where: { outreachId: params.outreachId } });
    return { status: 201, body: { data: sentMessageBody(sent, input.expectedVersion) } };
  });
});
