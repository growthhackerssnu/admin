import { researchUnitCostUsd } from "@/dh/lib/listup/aiUsage";
import { humanReviewResearchDailyLimit } from "@/dh/inngest/functions";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { assignableCandidateWhere, requireExternalReader } from "@/dh/lib/humanReview/access";
import { prisma } from "@/lib/prisma";
import { hasOpsRole } from "@/portal/lib/opsRoles";
import { memberPeople } from "@/hr/lib/memberPhotos";

export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  const round = await prisma.acquisitionRound.findFirst({ where: { endedAt: null }, select: { id: true } });
  const [assignable, researching, researchError, sentThisRound, intake, autoExcluded, researchQueued, unitCost, lastRun, byOwner, sentByOwner] = await Promise.all([
    prisma.candidate.count({ where: assignableCandidateWhere }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, autoExcludedAt: null, researchStatus: { in: ["queued", "running"] } } }),
    // 자동 제외된 기업은 조사하지 않으므로(결제 한도로 실패했다가 제외 처리된 756건 등) 오류로 세지 않는다.
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, autoExcludedAt: null, researchStatus: "error" } }),
    // 지금 수주 분기에 실제로 보낸 첫 메일 수('이미 배정됨'은 끝난 일까지 세서 의미가 없었다).
    round ? prisma.sentMessage.count({ where: { status: "sent", outreach: { acquisitionRoundId: round.id } } }) : 0,
    prisma.collectionIntakeControl.findUnique({ where: { id: "dh" } }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, autoExcludedAt: { not: null } } }),
    // 조사 큐(아직 꺼내지 않은 것). 수도꼭지를 열면 여기서 하루 한도만큼 나간다.
    prisma.researchTask.count({ where: { type: "company_research", pipeline: "human_review", status: "queued", candidate: { autoExcludedAt: null } } }),
    researchUnitCostUsd(),
    prisma.searchRun.findFirst({ where: { finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
    // 팀원별 배정 현황: 맡은 후보의 검토 상태별 수.
    prisma.candidate.groupBy({
      by: ["reviewOwnerId", "reviewStatus"],
      where: { originCollectedCompanyId: { not: null }, reviewOwnerId: { not: null } },
      _count: true,
    }),
    // 팀원별 이번 분기 발송 수.
    round
      ? prisma.outreach.groupBy({ by: ["ownerId"], where: { acquisitionRoundId: round.id, sendStatus: "sent" }, _count: true })
      : Promise.resolve([] as Array<{ ownerId: string | null; _count: number }>),
  ]);
  const ownerIds = [...new Set([...byOwner.map((r) => r.reviewOwnerId!), ...sentByOwner.flatMap((r) => (r.ownerId ? [r.ownerId] : []))])];
  const [nameRows, people] = await Promise.all([
    prisma.member.findMany({ where: { id: { in: ownerIds } }, select: { id: true, displayName: true } }),
    memberPeople(ownerIds),
  ]);
  const names = new Map(nameRows.map((m) => [m.id, m.displayName]));
  const members = ownerIds
    .map((id) => {
      const count = (statuses: string[]) => byOwner.filter((r) => r.reviewOwnerId === id && statuses.includes(r.reviewStatus ?? "unreviewed")).reduce((n, r) => n + r._count, 0);
      return {
        memberId: id,
        name: names.get(id) ?? "(알 수 없음)",
        photo: people.get(id)?.photo ?? null,
        unreviewed: count(["unreviewed"]),
        reviewing: count(["reviewing"]),
        approved: count(["approved"]),
        rejected: count(["rejected_fit", "rejected_contact"]),
        sentThisRound: sentByOwner.find((r) => r.ownerId === id)?._count ?? 0,
      };
    })
    .map((m) => ({ ...m, total: m.unreviewed + m.reviewing + m.approved + m.rejected }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "ko"));
  return {
    body: {
      data: {
        assignable,
        researching,
        researchError,
        sentThisRound,
        members,
        autoExcluded,
        intakePaused: intake?.paused ?? false,
        exclusionPaused: intake?.exclusionPaused ?? false,
        researchPaused: intake?.researchPaused ?? false,
        // 정한 한도가 없으면 서버 기본값(실제로 쓰는 값).
        researchDailyLimit: intake?.researchDailyLimit ?? humanReviewResearchDailyLimit(),
        researchDailyLimitSet: intake?.researchDailyLimit != null,
        researchQueued,
        researchUnitCostUsd: unitCost.unitUsd,
        researchUnitBasis: { finished: unitCost.finished, days: unitCost.days },
        lastCollectedAt: lastRun?.finishedAt?.toISOString() ?? null,
        intakeVersion: intake?.version ?? 1,
        canManage: member.role === "admin" || hasOpsRole(member, "external_lead"),
        pipelineEnabled: process.env.HUMAN_REVIEW_PIPELINE_ENABLED === "true",
      },
    },
  };
});
