import { companySite } from "@/dh/lib/companyLogo";
import type { Prisma } from "@/generated/prisma";
import { companyStage } from "@/dh/lib/humanReview/stage";
import { resendCutoff } from "@/dh/lib/humanReview/resend";

// 담당자·결정자 이름 옆 동그란 사진. 그핵드인 프로필을 인증한 회원만 사진이 있다.
// photo는 loadPhotoFinder()(@/hr/lib/memberPhotos)로 만든 함수. 생략하면 사진 없이 보낸다.
export type PhotoFinder = (notionPageId: string) => string | null;
const noPhoto: PhotoFinder = () => null;
export const personSelect = { id: true, displayName: true, claimedPersonEntry: { select: { notionPageId: true } } } as const;
type Person = { id: string; displayName: string; claimedPersonEntry: { notionPageId: string } | null };
const person = (m: Person, photo: PhotoFinder) => ({
  id: m.id,
  name: m.displayName,
  photo: m.claimedPersonEntry ? photo(m.claimedPersonEntry.notionPageId) : null,
});

export const reviewCandidateInclude = {
  company: { select: { id: true, name: true, websiteUrl: true, canonicalDomain: true } },
  reviewOwner: { select: personSelect },
  originCollectedCompany: {
    include: { item: { include: { source: { select: { id: true, name: true } } } } },
  },
  selectedContact: { select: { id: true, name: true, title: true } },
  selectedEndpoint: { select: { id: true, channel: true, address: true } },
  activeReviewDecision: { include: { decidedBy: { select: personSelect } } },
  outreaches: {
    select: {
      id: true,
      sendStatus: true,
      outcomeStatus: true,
      recipientContact: { select: { name: true } },
      sentMessages: { select: { sentAt: true }, orderBy: { sentAt: "desc" }, take: 1 },
    },
    orderBy: { createdAt: "desc" },
    take: 1,
  },
  tasks: {
    where: { pipeline: "human_review", type: "company_research", status: "failed" },
    select: { errorCode: true, errorMessage: true, errorRetryable: true },
    orderBy: { createdAt: "desc" },
    take: 1,
  },
} as const satisfies Prisma.CandidateInclude;

export type ReviewCandidateRow = Prisma.CandidateGetPayload<{
  include: typeof reviewCandidateInclude;
}>;

export function serializeReviewDecision(
  row: NonNullable<ReviewCandidateRow["activeReviewDecision"]>,
  photo: PhotoFinder = noPhoto,
) {
  return {
    id: row.id,
    candidateId: row.candidateId,
    action: row.action,
    fit: row.fit,
    contactResult: row.contactResult,
    researchId: row.researchId,
    contactId: row.contactId,
    endpointId: row.endpointId,
    note: row.note,
    decidedBy: person(row.decidedBy, photo),
    createdAt: row.createdAt.toISOString(),
  };
}

/** 오래전 보낸 메시지에 답이 없어 검토 큐로 돌아온 후보인가(재전송). */
function isResending(row: ReviewCandidateRow) {
  const last = row.outreaches[0];
  const sentAt = last?.sentMessages[0]?.sentAt;
  return (
    (row.reviewStatus === "unreviewed" || row.reviewStatus === "reviewing") &&
    !!sentAt && sentAt <= resendCutoff(new Date()) &&
    (!last!.outcomeStatus || last!.outcomeStatus === "pending" || last!.outcomeStatus === "unresolved")
  );
}

export function serializeReviewCandidate(row: ReviewCandidateRow, viewerId: string, photo: PhotoFinder = noPhoto) {
  const origin = row.originCollectedCompany;
  const failed = row.tasks[0];
  return {
    id: row.id,
    revision: row.revision,
    company: {
      id: row.company.id,
      name: row.company.name,
      summary: origin?.summary ?? null,
      websiteUrl: companySite(row.company),
    },
    discovery: {
      sourceId: origin?.item.source.id ?? null,
      sourceName: origin?.item.source.name ?? null,
      url: origin?.item.url ?? null,
      collectedAt: (origin?.item.extractedAt ?? origin?.item.publishedAt ?? row.createdAt).toISOString(),
    },
    // 단계·종료 사유·조사 진행. 화면은 아래 개별 상태 필드를 조합하지 말고 이 값을 쓴다.
    ...companyStage({
      researchStatus: row.researchStatus,
      reviewStatus: row.reviewStatus,
      reviewOwnerId: row.reviewOwnerId,
      autoExcludedAt: row.autoExcludedAt,
      latestOutreach: row.outreaches[0] ?? null,
      resending: isResending(row),
    }),
    researchStatus: row.researchStatus,
    reviewStatus: row.reviewStatus,
    owner: row.reviewOwner ? person(row.reviewOwner, photo) : null,
    selectedRecipient: row.selectedContact && row.selectedEndpoint
      ? {
          contactId: row.selectedContact.id,
          endpointId: row.selectedEndpoint.id,
          name: row.selectedContact.name,
          title: row.selectedContact.title,
          channel: row.selectedEndpoint.channel,
          address: row.selectedEndpoint.address,
        }
      : null,
    // 재전송이면 지난 발송 업무 대신 새 업무를 만든다(지난 것은 resend로만 알린다).
    outreachId: isResending(row) ? null : (row.outreaches[0]?.id ?? null),
    // 재전송: 지난번 보낸 상대·날짜. 답이 없어 검토 큐로 돌아온 후보에만 있다(다른 담당자를 고른다).
    resend: isResending(row)
        ? { recipientName: row.outreaches[0]!.recipientContact?.name ?? null, sentAt: row.outreaches[0]!.sentMessages[0]!.sentAt.toISOString() }
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    error: failed && row.researchStatus === "error"
      ? {
          code: failed.errorCode ?? "RESEARCH_FAILED",
          message: failed.errorMessage ?? "조사에 실패했습니다.",
          retryable: failed.errorRetryable ?? false,
        }
      : null,
    autoExclusion: row.autoExcludedAt
      ? {
          excludedAt: row.autoExcludedAt.toISOString(),
          category: row.autoExcludedCategory,
          reason: row.autoExcludedReason,
        }
      : null,
    canEdit: row.reviewOwnerId === viewerId,
  };
}
