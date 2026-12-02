import type { Prisma } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { assertRoundOpen } from "@/dh/lib/rounds";
import { draftContextMismatch, loadOutreachContext } from "@/dh/lib/humanReview/context";
import { hasMissingInput } from "@/dh/lib/humanReview/messageTemplate";

// 첫 발송 기록(대협봇 컨택의 시작). '발송 완료 표시'(사람이 밖에서 보낸 뒤 기록)와
// '바로 보내기'(admin@ghsnu.com Gmail로 보내고 기록)가 같은 검사·기록을 쓴다.

type Tx = Prisma.TransactionClient;
export type FirstSendInput = { expectedVersion: number; draftRevision: number };

/** 보낼 수 있는지 검사하고 업무·초안을 돌려준다: 버전·첫 발송·분기 열림·승인·수신자·초안 문맥·입력 필요 칸. */
export async function loadSendable(tx: Tx, outreachId: string, input: FirstSendInput) {
  const outreach = await tx.outreach.findUniqueOrThrow({
    where: { id: outreachId },
    include: {
      candidate: true,
      acquisitionRound: { select: { endedAt: true } },
      recipientContact: true,
      recipientEndpoint: true,
      sentMessages: { select: { id: true }, take: 1 },
    },
  });
  if (outreach.version !== input.expectedVersion)
    throw new ApiError("VERSION_CONFLICT", "메시지 업무가 변경됐습니다. 다시 조회하세요.");
  if (outreach.sendStatus !== "before_send" || outreach.sentMessages.length)
    throw new ApiError("STATE_CONFLICT", "첫 발송은 이미 기록됐습니다.");
  assertRoundOpen(outreach);
  if (
    outreach.currentRevision !== input.draftRevision ||
    !outreach.recipientContact || !outreach.recipientEndpoint ||
    (outreach.candidate && outreach.candidate.reviewStatus !== "approved")
  ) throw new ApiError("STATE_CONFLICT", "현재 승인·수신자·초안이 필요합니다.");
  const draft = await tx.messageDraftRevision.findUnique({
    where: { outreachId_revision: { outreachId: outreach.id, revision: input.draftRevision } },
  });
  if (!draft || draftContextMismatch(draft, outreach, await loadOutreachContext(tx, outreach)).length)
    throw new ApiError("DRAFT_CONTEXT_CHANGED", "현재 조사·수신자·분기와 초안이 다릅니다. 먼저 수정하거나 다시 생성하세요.");
  if (hasMissingInput(draft.subject, draft.body))
    throw new ApiError("STATE_CONFLICT", "초안에 입력 필요로 표시된 부분이 남아 있습니다. 채운 뒤 기록하세요.");
  return {
    outreach: { ...outreach, recipientContact: outreach.recipientContact, recipientEndpoint: outreach.recipientEndpoint },
    draft,
  };
}

type Sendable = Awaited<ReturnType<typeof loadSendable>>;

/** 발송 스냅샷 한 줄. status=sending은 Gmail로 보내는 중(그동안 다른 발송을 막는다). */
export function createSentSnapshot(tx: Tx, { outreach, draft }: Sendable, memberId: string, sentAt: Date, status: "sent" | "sending") {
  return tx.sentMessage.create({
    data: {
      outreachId: outreach.id,
      targetQuarterId: outreach.currentTargetQuarterId,
      channel: outreach.recipientEndpoint.channel,
      recipientContactId: outreach.recipientContact.id,
      recipientEndpointId: outreach.recipientEndpoint.id,
      recipientNameSnapshot: outreach.recipientContact.name,
      addressSnapshot: outreach.recipientEndpoint.address,
      subjectSnapshot: draft.subject,
      bodySnapshot: draft.body,
      templateId: draft.templateId,
      templateVersion: draft.templateVersion,
      draftRevision: draft.revision,
      recordedById: memberId,
      sentAt,
      status,
    },
  });
}

/** 업무를 '보냄'으로 넘기고 결과 기록·컨택을 시작한다. */
export async function markOutreachSent(tx: Tx, { outreach }: Sendable, expectedVersion: number, memberId: string, sentAt: Date) {
  const changed = await tx.outreach.updateMany({
    where: { id: outreach.id, version: expectedVersion, sendStatus: "before_send" },
    data: {
      sendStatus: "sent",
      workStage: "response_check",
      lastSentQuarterId: outreach.currentTargetQuarterId,
      outcomeStatus: "pending",
      version: { increment: 1 },
    },
  });
  if (!changed.count) throw new ApiError("STATE_CONFLICT", "다른 발송 기록이 먼저 저장됐습니다.");
  await tx.outreachOutcomeEvent.create({
    data: { outreachId: outreach.id, fromStatus: null, toStatus: "pending", source: "send_record", actorId: memberId },
  });
  // 첫 발송이 곧 대협봇 컨택의 시작이다. 발송을 취소했다가 다시 기록하면 있던 컨택을 그대로 쓴다.
  await tx.engagement.upsert({
    where: { outreachId: outreach.id },
    create: {
      companyId: outreach.companyId,
      source: "outbound_bot",
      outreachId: outreach.id,
      ownerId: outreach.ownerId,
      counterpartContactId: outreach.recipientContact.id,
      targetQuarterId: outreach.currentTargetQuarterId,
      startedAt: sentAt,
      createdById: memberId,
    },
    update: {},
  });
}

export function sentMessageBody(
  sent: { id: string; outreachId: string; targetQuarterId: string | null; channel: string; recipientNameSnapshot: string; addressSnapshot: string; subjectSnapshot: string | null; bodySnapshot: string; draftRevision: number | null; sentAt: Date; createdAt: Date; recordedById: string | null },
  expectedVersion: number,
) {
  return {
    sentMessage: {
      id: sent.id,
      outreachId: sent.outreachId,
      targetQuarterId: sent.targetQuarterId,
      channel: sent.channel,
      recipientNameSnapshot: sent.recipientNameSnapshot,
      addressSnapshot: sent.addressSnapshot,
      subjectSnapshot: sent.subjectSnapshot,
      bodySnapshot: sent.bodySnapshot,
      draftRevision: sent.draftRevision,
      sentAt: sent.sentAt.toISOString(),
      createdAt: sent.createdAt.toISOString(),
      recordedById: sent.recordedById,
    },
    outreachVersion: expectedVersion + 1,
    outcomeStatus: "pending" as const,
  };
}
