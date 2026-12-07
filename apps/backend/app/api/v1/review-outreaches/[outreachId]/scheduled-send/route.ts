import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireReviewOwner } from "@/dh/lib/humanReview/access";
import { loadSendable } from "@/dh/lib/humanReview/firstSend";
import { sender } from "@/dh/lib/humanReview/emailSend";
import { ApiError } from "@/dh/lib/errors";
import { scheduleSendAt } from "@/dh/inngest/client";
import { prisma } from "@/lib/prisma";

// PUT /review-outreaches/:id/scheduled-send {expectedVersion, draftRevision, scheduledAt} — 메일 보내기 예약(있으면 바꾼다).
// DELETE — 예약 취소. 보내기는 예약 시각에 도는 Inngest 함수(portal/inngest.ts scheduledSendDue)가 한다.
const input = z
  .object({ expectedVersion: z.number().int().positive(), draftRevision: z.number().int().positive(), scheduledAt: z.string().datetime({ offset: true }) })
  .strict();

async function ownerCheck(outreachId: string, member: Parameters<typeof requireReviewOwner>[0]) {
  const owner = await prisma.outreach.findUnique({ where: { id: outreachId }, select: { ownerId: true } });
  if (!owner) throw new ApiError("NOT_FOUND", "메시지 업무를 찾지 못했습니다.");
  requireReviewOwner(member, owner.ownerId);
}

export const PUT = withListupApiHandler<{ outreachId: string }>(async (req, { member, params }) => {
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "예약 요청이 올바르지 않습니다.");
  await ownerCheck(params.outreachId, member);
  sender();
  const at = new Date(parsed.data.scheduledAt);
  if (at.getTime() < Date.now() + 60_000) throw new ApiError("VALIDATION_ERROR", "예약 시각은 지금부터 1분 뒤 이후로 정하세요.");
  if (at.getTime() > Date.now() + 60 * 86_400_000) throw new ApiError("VALIDATION_ERROR", "예약은 60일 안으로만 할 수 있습니다.");
  // 지금 보낼 수 있는 상태인지 미리 검사한다(시각이 되면 한 번 더 검사한다).
  const sendable = await prisma.$transaction((tx) => loadSendable(tx, params.outreachId, parsed.data));
  if (sendable.outreach.recipientEndpoint.channel !== "email") throw new ApiError("STATE_CONFLICT", "이메일 수신자만 예약할 수 있습니다.");
  const data = { draftRevision: parsed.data.draftRevision, expectedVersion: parsed.data.expectedVersion, scheduledAt: at, memberId: member.id, status: "scheduled", error: null };
  const row = await prisma.dhScheduledSend.upsert({ where: { outreachId: params.outreachId }, create: { outreachId: params.outreachId, ...data }, update: data });
  await scheduleSendAt(params.outreachId, row.scheduledAt);
  return { body: { data: { scheduledAt: row.scheduledAt.toISOString(), status: row.status, error: null } } };
});

export const DELETE = withListupApiHandler<{ outreachId: string }>(async (_req, { member, params }) => {
  await ownerCheck(params.outreachId, member);
  const removed = await prisma.dhScheduledSend.deleteMany({ where: { outreachId: params.outreachId, status: { in: ["scheduled", "failed"] } } });
  if (!removed.count) throw new ApiError("STATE_CONFLICT", "취소할 예약이 없거나 이미 보내는 중입니다.");
  return { body: { data: null } };
});
