import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireReviewOwner } from "@/dh/lib/humanReview/access";
import { createSentSnapshot, loadSendable, markOutreachSent, sentMessageBody } from "@/dh/lib/humanReview/firstSend";
import { defaultSignature, sendMail } from "@/dh/lib/mailTriage/gmail";
import { loadSender } from "@/dh/lib/humanReview/messageTemplateStore";
import { withSignature } from "@/dh/lib/humanReview/emailBody";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// POST /review-outreaches/:id/email-sends — 이메일 수신자에게 초안을 admin@ghsnu.com Gmail로 바로 보내고 첫 발송으로 기록한다.
// 학회소개서(대협 설정 > 수주 분기)가 올라가 있으면 첨부한다. 링크드인 수신자는 지금처럼 복사해서 보내고 '발송 완료 표시'를 쓴다.
// 두 번 보내지 않게: 먼저 '보내는 중'(sending) 스냅샷을 만들어 다른 발송을 막고, 보낸 뒤 '보냄'으로 바꾼다. 보내기가 실패하면 그 줄을 지운다.
const input = z.object({ expectedVersion: z.number().int().positive(), draftRevision: z.number().int().positive() }).strict();

const sender = () => {
  const address = process.env.DH_SEND_USER?.trim() || process.env.MAIL_TRIAGE_USER?.trim();
  if (!address) throw new ApiError("STATE_CONFLICT", "발송 계정이 설정되지 않았습니다(DH_SEND_USER).");
  return { address, name: process.env.DH_SEND_FROM_NAME?.trim() || "Official Growth Hackers" };
};

async function brochure() {
  const row = await prisma.salesSetting.findUnique({ where: { id: "default" }, select: { brochureUrl: true, brochureName: true } });
  if (!row?.brochureUrl) return [];
  const res = await fetch(row.brochureUrl, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new ApiError("STATE_CONFLICT", "학회소개서 파일을 불러오지 못했습니다. 수주 분기 설정에서 다시 올려 주세요.");
  return [{ filename: row.brochureName || "Growth Hackers 학회소개서.pdf", mimeType: "application/pdf", content: Buffer.from(await res.arrayBuffer()) }];
}

export const POST = withListupApiHandler<{ outreachId: string }>(async (req, { member, params }) => {
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "발송 요청이 올바르지 않습니다.");
  const owner = await prisma.outreach.findUnique({ where: { id: params.outreachId }, select: { ownerId: true } });
  if (!owner) throw new ApiError("NOT_FOUND", "메시지 업무를 찾지 못했습니다.");
  requireReviewOwner(member, owner.ownerId);
  const from = sender();

  // 1) 검사하고 '보내는 중'으로 자리를 잡는다.
  const { sendable, pendingId } = await prisma.$transaction(async (tx) => {
    const sendable = await loadSendable(tx, params.outreachId, parsed.data);
    if (sendable.outreach.recipientEndpoint.channel !== "email")
      throw new ApiError("STATE_CONFLICT", "이메일 수신자만 바로 보낼 수 있습니다. 링크드인은 복사해서 보낸 뒤 발송 완료로 표시하세요.");
    const pending = await createSentSnapshot(tx, sendable, member.id, new Date(), "sending");
    return { sendable, pendingId: pending.id };
  });

  // 2) 보낸다(Gmail 서명은 못 읽어도 보내기는 막지 않는다).
  try {
    const [signature, lead] = await Promise.all([
      defaultSignature(from.address).catch(() => null),
      loadSender(prisma).then((s) => s.leadName).catch(() => null),
    ]);
    const body = await withSignature(sendable.draft.body, signature, lead);
    await sendMail(from.address, {
      from,
      to: { name: sendable.outreach.recipientContact.name, address: sendable.outreach.recipientEndpoint.address },
      subject: sendable.draft.subject ?? "",
      ...body,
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
    await markOutreachSent(tx, sendable, parsed.data.expectedVersion, member.id, sentAt);
    return tx.sentMessage.update({ where: { id: pendingId }, data: { status: "sent", sentAt } });
  });
  return { status: 201, body: { data: sentMessageBody(sent, parsed.data.expectedVersion) } };
});
