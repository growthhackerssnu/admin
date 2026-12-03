import { inngest } from "./client";
import { runPreResearch } from "@/dh/lib/crm/preResearch";
import { prisma } from "@/lib/prisma";

// 사전조사 담당자를 처음 배정하면 사전조사봇을 한 번 돌린다(이미 결과가 있으면 건너뛴다 — 다시 조사는 버튼으로).
export const preResearchOnAssign = inngest.createFunction(
  { id: "dh-pre-research", retries: 1, concurrency: { limit: 2 } },
  { event: "dh/engagement.pre-research" },
  async ({ event, step }) =>
    step.run("research", async () => {
      const { engagementId } = event.data as { engagementId: string };
      const row = await prisma.engagement.findUnique({ where: { id: engagementId }, select: { preResearchAt: true } });
      if (!row || row.preResearchAt) return { skipped: true };
      await runPreResearch(engagementId);
      return { done: true };
    }),
);
