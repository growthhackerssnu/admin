import { researchUnitCostUsd } from "@/dh/lib/listup/aiUsage";
import { humanReviewResearchDailyLimit } from "@/dh/inngest/functions";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { assignableCandidateWhere, requireExternalReader } from "@/dh/lib/humanReview/access";
import { prisma } from "@/lib/prisma";
import { hasOpsRole } from "@/portal/lib/opsRoles";

export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  const [assignable, researching, researchError, assigned, intake, autoExcluded, researchQueued, unitCost, lastRun] = await Promise.all([
    prisma.candidate.count({ where: assignableCandidateWhere }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, autoExcludedAt: null, researchStatus: { in: ["queued", "running"] } } }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, researchStatus: "error" } }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, reviewOwnerId: { not: null } } }),
    prisma.collectionIntakeControl.findUnique({ where: { id: "dh" } }),
    prisma.candidate.count({ where: { originCollectedCompanyId: { not: null }, autoExcludedAt: { not: null } } }),
    // 조사 큐(아직 꺼내지 않은 것). 수도꼭지를 열면 여기서 하루 한도만큼 나간다.
    prisma.researchTask.count({ where: { type: "company_research", pipeline: "human_review", status: "queued", candidate: { autoExcludedAt: null } } }),
    researchUnitCostUsd(),
    prisma.searchRun.findFirst({ where: { finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  return {
    body: {
      data: {
        assignable,
        researching,
        researchError,
        assigned,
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
