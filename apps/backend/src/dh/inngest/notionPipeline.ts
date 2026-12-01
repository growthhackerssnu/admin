import { inngest } from "./client";
import { pipelineStatus, pushEngagement, syncFromNotion } from "@/dh/lib/crm/notionPipeline";
import { prisma } from "@/lib/prisma";

// 컨택 저장 뒤 노션 수주 현황에 쓴다(queueNotionPush). 실패하면 세 번까지 다시 하고, 사유는 컨택에 남는다.
// ponytail: 동시 실행 1개로 같은 기업 행을 두 번 만드는 경합을 막는다. 쓰기가 많아지면 engagementId별 concurrency key로.
export const pushEngagementToNotion = inngest.createFunction(
  { id: "dh-notion-pipeline-push", retries: 3, concurrency: { limit: 1 } },
  { event: "dh/engagement.notion-push" },
  async ({ event, step }) =>
    step.run("push", () => pushEngagement(prisma, (event.data as { engagementId: string }).engagementId)),
);

// 10분마다 노션 수주 현황 → 컨택(노션 회원 동기화와 같은 주기). 노션에는 바뀐 걸 알려주는 쪽이 없어서 주기적으로 읽는다.
// 연결이 안 돼 있으면 건너뛴다(대협 설정에 안내가 보인다). 끝에 노션 쓰기가 실패했던 컨택을 다시 민다.
export const syncNotionPipelineCron = inngest.createFunction(
  { id: "dh-notion-pipeline-sync", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/10 * * * *" },
  async ({ step }) =>
    step.run("sync", async () => {
      const status = await pipelineStatus(true);
      if (!status.connected) return { skipped: status.message };
      const s = await syncFromNotion(prisma, { apply: true });
      // 전에 노션 쓰기가 실패한 컨택(연결 전에 저장한 것 포함)을 다시 맞춘다.
      const failed = await prisma.engagement.findMany({ where: { notionSyncError: { not: null } }, select: { id: true }, take: 50 });
      let retried = 0;
      for (const { id } of failed) retried += await pushEngagement(prisma, id).then(() => 1, () => 0);
      return {
        retried,
        rows: s.rows,
        companiesCreated: s.companiesCreated,
        engagementsCreated: s.engagementsCreated,
        engagementsLinked: s.engagementsLinked,
        engagementsUpdated: s.engagementsUpdated,
        notionUpdates: s.notionUpdates,
        errors: s.errors,
      };
    }),
);
