import { prisma } from "@/lib/prisma";
import { ApiError } from "@/dh/lib/errors";
import { createSentSnapshot, loadSendable, markOutreachSent, sentMessageBody, type FirstSendInput } from "@/dh/lib/humanReview/firstSend";
import { defaultSignature, sendMail } from "@/dh/lib/mailTriage/gmail";
import { loadSender } from "@/dh/lib/humanReview/messageTemplateStore";
import { withSignature } from "@/dh/lib/humanReview/emailBody";

// 대협 '메일 보내기': 이메일 수신자에게 초안을 admin@ghsnu.com Gmail로 보내고 첫 발송으로 기록한다(바로 보내기·예약 보내기 공통).
// Gmail 서명(현 팀장일 때)과 학회소개서를 붙인다. 두 번 보내지 않게 '보내는 중' 스냅샷으로 자리를 잡고, 실패하면 지운다.

export function sender() {
  const address = process.env.DH_SEND_USER?.trim() || process.env.MAIL_TRIAGE_USER?.trim();
  if (!address) throw new ApiError("STATE_CONFLICT", "발송 계정이 설정되지 않았습니다(DH_SEND_USER).");
  return { address, name: process.env.DH_SEND_FROM_NAME?.trim() || "Official Growth Hackers" };
}

async function brochure() {
  const row = await prisma.salesSetting.findUnique({ where: { id: "default" }, select: { brochureUrl: true, brochureName: true } });
  if (!row?.brochureUrl) return [];
  const res = await fetch(row.brochureUrl, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new ApiError("STATE_CONFLICT", "학회소개서 파일을 불러오지 못했습니다. 수주 분기 설정에서 다시 올려 주세요.");
  return [{ filename: row.brochureName || "Growth Hackers 학회소개서.pdf", mimeType: "application/pdf", content: Buffer.from(await res.arrayBuffer()) }];
}

/** 검사 → 보냄 → 기록. memberId는 기록하는 사람(예약이면 예약한 사람). */
export async function sendOutreachEmail(outreachId: string, input: FirstSendInput, memberId: string) {
  const from = sender();
  // 1) 검사하고 '보내는 중'으로 자리를 잡는다.
  const { sendable, pendingId } = await prisma.$transaction(async (tx) => {
    const sendable = await loadSendable(tx, outreachId, input);
    if (sendable.outreach.recipientEndpoint.channel !== "email")
      throw new ApiError("STATE_CONFLICT", "이메일 수신자만 바로 보낼 수 있습니다. 링크드인은 복사해서 보낸 뒤 발송 완료로 표시하세요.");
    const pending = await createSentSnapshot(tx, sendable, memberId, new Date(), "sending");
    return { sendable, pendingId: pending.id };
  });

  // 2) 보낸다(Gmail 서명은 못 읽어도 보내기는 막지 않는다).
  try {
    const [signature, lead] = await Promise.all([
      defaultSignature(from.address).catch(() => null),
      loadSender(prisma).then((s) => s.leadName).catch(() => null),
    ]);
    await sendMail(from.address, {
      from,
      to: { name: sendable.outreach.recipientContact.name, address: sendable.outreach.recipientEndpoint.address },
      subject: sendable.draft.subject ?? "",
      ...withSignature(sendable.draft.body, signature, lead),
      attachments: await brochure(),
    });
  } catch (error) {
    await prisma.sentMessage.delete({ where: { id: pendingId } }).catch(() => undefined);
    if (error instanceof ApiError) throw error;
    console.error("[dh] email send failed", error);
    throw new ApiError("STATE_CONFLICT", "메일을 보내지 못했습니다. 잠시 후 다시 시도하세요(보내지 않았습니다).");
  }

  // 3) 보냄으로 기록한다.
  const sentAt = new Date();
  const sent = await prisma.$transaction(async (tx) => {
    await markOutreachSent(tx, sendable, input.expectedVersion, memberId, sentAt);
    return tx.sentMessage.update({ where: { id: pendingId }, data: { status: "sent", sentAt } });
  });
  return sentMessageBody(sent, input.expectedVersion);
}

/** 시각이 된 예약을 보낸다(예약 시각의 Inngest 이벤트, 놓친 것은 1시간마다 점검). 바뀐 업무·초안이면 보내지 않고 사유를 남긴다. */
export async function sendDueScheduled(now = new Date()) {
  const due = await prisma.dhScheduledSend.findMany({ where: { status: "scheduled", scheduledAt: { lte: now } }, take: 20, orderBy: { scheduledAt: "asc" } });
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    // 다른 실행이 먼저 잡았으면 건너뛴다.
    const claimed = await prisma.dhScheduledSend.updateMany({ where: { outreachId: row.outreachId, status: "scheduled" }, data: { status: "sending" } });
    if (!claimed.count) continue;
    try {
      await sendOutreachEmail(row.outreachId, { expectedVersion: row.expectedVersion, draftRevision: row.draftRevision }, row.memberId);
      await prisma.dhScheduledSend.delete({ where: { outreachId: row.outreachId } });
      sent += 1;
    } catch (error) {
      const message =
        error instanceof ApiError && ["VERSION_CONFLICT", "DRAFT_CONTEXT_CHANGED", "STATE_CONFLICT"].includes(error.code)
          ? `보내지 않음: ${error.message}`
          : "보내지 못했습니다. 다시 예약하거나 바로 보내세요.";
      await prisma.dhScheduledSend.update({ where: { outreachId: row.outreachId }, data: { status: "failed", error: message.slice(0, 300) } });
      failed += 1;
    }
  }
  return { due: due.length, sent, failed };
}
