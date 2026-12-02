import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead } from "@/dh/lib/humanReview/access";
import { prisma } from "@/lib/prisma";

// POST /review-queue/research-retries — 조사 오류(자동 제외 안 된 것, 다시 해 볼 수 있는 오류)를 모두 조사 대기로 돌린다.
// 바로 돌리지 않고 대기열에 넣는다: 하루 조사 한도(수도꼭지)대로 매일 새벽에 꺼내 조사한다.
export const POST = withListupApiHandler(async (_req, { member }) => {
  requireExternalLead(member);
  const candidates = await prisma.candidate.findMany({
    where: { originCollectedCompanyId: { not: null }, autoExcludedAt: null, researchStatus: "error", originSearchRunId: { not: null } },
    select: { id: true, originSearchRunId: true },
  });
  let requeued = 0;
  for (const candidate of candidates) {
    const failed = await prisma.researchTask.findFirst({
      where: { candidateId: candidate.id, type: "company_research", pipeline: "human_review", status: "failed" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, errorRetryable: true },
    });
    if (!failed?.errorRetryable) continue;
    const done = await prisma.$transaction(async (tx) => {
      const changed = await tx.candidate.updateMany({
        where: { id: candidate.id, researchStatus: "error" },
        data: { researchStatus: "queued", revision: { increment: 1 } },
      });
      if (!changed.count) return false;
      await tx.researchTask.create({
        data: {
          searchRunId: candidate.originSearchRunId!,
          candidateId: candidate.id,
          parentTaskId: failed.id,
          type: "company_research",
          pipeline: "human_review",
          trigger: "retry",
          requestedInformation: [],
          status: "queued",
        },
      });
      return true;
    });
    if (done) requeued += 1;
  }
  return { body: { data: { requeued, skipped: candidates.length - requeued } } };
});
