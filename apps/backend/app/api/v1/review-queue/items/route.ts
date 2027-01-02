import { companySite } from "@/dh/lib/companyLogo";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { assignableCandidateWhere, requireExternalLead } from "@/dh/lib/humanReview/access";
import { personSelect } from "@/dh/lib/humanReview/serializers";
import { ApiError } from "@/dh/lib/errors";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";
import { prisma } from "@/lib/prisma";

// ponytail: 한 번에 500건까지만. 목록이 그보다 길어지면 페이지를 나눈다.
const LIMIT = 500;

const candidateSelect = {
  id: true,
  researchStatus: true,
  createdAt: true,
  company: { select: { name: true, websiteUrl: true, canonicalDomain: true } },
  originCollectedCompany: { select: { summary: true, item: { select: { extractedAt: true, publishedAt: true, source: { select: { name: true } } } } } },
} as const;

/**
 * GET /review-queue/items?kind=researching|assignable|sent — 대협 설정 '현재 검토 큐' 숫자를 누르면 뜨는 목록.
 * 숫자(/review-queue/summary)와 같은 조건으로 센 것들을 그대로 준다. 보낸 것은 누가·누구에게·무엇을 보냈는지까지.
 */
export const GET = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const kind = new URL(req.url).searchParams.get("kind");
  if (kind === "researching" || kind === "assignable") {
    const rows = await prisma.candidate.findMany({
      where: kind === "researching"
        ? { originCollectedCompanyId: { not: null }, autoExcludedAt: null, researchStatus: { in: ["queued", "running"] } }
        : assignableCandidateWhere(),
      select: candidateSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: LIMIT,
    });
    return {
      body: {
        data: rows.map((row) => ({
          candidateId: row.id,
          name: row.company.name,
          website: companySite(row.company),
          summary: row.originCollectedCompany?.summary ?? null,
          source: row.originCollectedCompany?.item.source.name ?? null,
          at: (row.originCollectedCompany?.item.extractedAt ?? row.originCollectedCompany?.item.publishedAt ?? row.createdAt).toISOString(),
          researchStatus: row.researchStatus,
          sent: null,
        })),
      },
    };
  }
  if (kind !== "sent") throw new ApiError("VALIDATION_ERROR", "kind는 researching, assignable, sent 중 하나입니다.");

  const round = await prisma.acquisitionRound.findFirst({ where: { endedAt: null }, select: { id: true } });
  if (!round) return { body: { data: [] } };
  const [rows, photo] = await Promise.all([
    prisma.sentMessage.findMany({
      where: { status: "sent", outreach: { acquisitionRoundId: round.id } },
      select: {
        id: true,
        channel: true,
        sentAt: true,
        recipientNameSnapshot: true,
        addressSnapshot: true,
        subjectSnapshot: true,
        bodySnapshot: true,
        outreach: {
          select: {
            candidateId: true,
            company: { select: { name: true, websiteUrl: true, canonicalDomain: true } },
            owner: { select: personSelect },
            candidate: { select: { originCollectedCompany: { select: { summary: true, item: { select: { source: { select: { name: true } } } } } } } },
          },
        },
      },
      orderBy: [{ sentAt: "desc" }, { id: "desc" }],
      take: LIMIT,
    }),
    loadPhotoFinder(),
  ]);
  return {
    body: {
      data: rows.map((row) => {
        const owner = row.outreach.owner;
        const origin = row.outreach.candidate?.originCollectedCompany;
        return {
          candidateId: row.outreach.candidateId,
          name: row.outreach.company.name,
          website: companySite(row.outreach.company),
          summary: origin?.summary ?? null,
          source: origin?.item.source.name ?? null,
          at: row.sentAt.toISOString(),
          researchStatus: null,
          sent: {
            by: { id: owner.id, name: owner.displayName, photo: owner.claimedPersonEntry ? photo(owner.claimedPersonEntry.notionPageId) : null },
            channel: row.channel,
            recipient: row.recipientNameSnapshot,
            address: row.addressSnapshot,
            subject: row.subjectSnapshot,
            body: row.bodySnapshot,
          },
        };
      }),
    },
  };
});
