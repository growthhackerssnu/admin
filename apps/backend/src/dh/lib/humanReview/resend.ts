import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

// 재전송(다른 담당자): 대협 수주 시도 ① 신규 기업 발굴의 규칙(노션 Company_DB 링크드인 시트 "재전송(다른 담당자)").
// 첫 메시지가 씹힌 기업은 시간이 지나면 다른 담당자에게 다시 보낼 수 있다. 미팅·답장이 있었던 곳은
// ② 과거 기업 재컨택(수주 관리 "재컨택할 곳")으로 가므로 여기서 다시 보내지 않는다.

/** 마지막 발송 뒤 이만큼 지나고도 답이 없으면 검토 큐로 돌려보낸다(한 수주 분기 남짓). */
export const RESEND_AFTER_DAYS = 90;
const NO_REPLY = ["pending", "unresolved"] as const;

export const resendCutoff = (now: Date) => new Date(+now - RESEND_AFTER_DAYS * 86_400_000);

/**
 * 검토 큐에 둘 수 있는 기업: 프로젝트가 없고, 보낸 메시지가 없거나 전부 오래전에 보내 답이 없는 곳.
 * 아직 안 보낸 메시지 업무가 있거나 답이 온 곳은 빼낸다.
 */
export function resendableCompanyWhere(now: Date): Prisma.CompanyWhereInput {
  return {
    pastProjects: { none: {} },
    outreaches: {
      none: {
        OR: [
          { outcomeStatus: { notIn: [...NO_REPLY] } },
          { outcomeStatus: null },
          { sentMessages: { none: {} } },
          { sentMessages: { some: { sentAt: { gt: resendCutoff(now) } } } },
        ],
      },
    },
    engagements: { none: { stage: { in: ["discussing", "won", "completed"] } } },
  };
}

/** 지난번 보낸 상대(답이 없던 담당자). 재전송은 다른 담당자에게 보내야 한다. */
export async function previousRecipientIds(tx: Prisma.TransactionClient, companyId: string) {
  const rows = await tx.outreach.findMany({
    where: { companyId, sentMessages: { some: {} } },
    select: { recipientContactId: true },
  });
  return new Set(rows.flatMap((r) => (r.recipientContactId ? [r.recipientContactId] : [])));
}

/**
 * 승인까지 해서 보냈는데 오래 답이 없는 후보를 검토 전으로 되돌린다(담당자·고른 관계자는 비운다).
 * 수집 작업(매일)이 자동 제외 뒤에 부른다.
 */
export async function requeueForResend(now = new Date()) {
  const rows = await prisma.candidate.findMany({
    where: {
      reviewStatus: "approved",
      autoExcludedAt: null,
      company: { ...resendableCompanyWhere(now), outreaches: { some: { sentMessages: { some: {} } }, ...resendableCompanyWhere(now).outreaches } },
    },
    select: { id: true, revision: true },
  });
  let requeued = 0;
  for (const row of rows) {
    const changed = await prisma.candidate.updateMany({
      where: { id: row.id, revision: row.revision, reviewStatus: "approved" },
      data: {
        reviewStatus: "unreviewed",
        reviewOwnerId: null,
        selectedContactId: null,
        selectedEndpointId: null,
        activeReviewDecisionId: null,
        revision: { increment: 1 },
      },
    });
    requeued += changed.count;
  }
  return { checked: rows.length, requeued };
}
