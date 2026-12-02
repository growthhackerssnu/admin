import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireReviewOwner } from "@/dh/lib/humanReview/access";
import { sendOutreachEmail } from "@/dh/lib/humanReview/emailSend";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// POST /review-outreaches/:id/email-sends — 이메일 수신자에게 초안을 admin@ghsnu.com Gmail로 바로 보내고 첫 발송으로 기록한다(emailSend.ts).
// 링크드인 수신자는 지금처럼 복사해서 보내고 '발송 완료 표시'를 쓴다.
const input = z.object({ expectedVersion: z.number().int().positive(), draftRevision: z.number().int().positive() }).strict();

export const POST = withListupApiHandler<{ outreachId: string }>(async (req, { member, params }) => {
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "발송 요청이 올바르지 않습니다.");
  const owner = await prisma.outreach.findUnique({ where: { id: params.outreachId }, select: { ownerId: true } });
  if (!owner) throw new ApiError("NOT_FOUND", "메시지 업무를 찾지 못했습니다.");
  requireReviewOwner(member, owner.ownerId);
  const body = await sendOutreachEmail(params.outreachId, parsed.data, member.id);
  // 예약이 있었으면 바로 보냈으니 지운다.
  await prisma.dhScheduledSend.deleteMany({ where: { outreachId: params.outreachId } });
  return { status: 201, body: { data: body } };
});
