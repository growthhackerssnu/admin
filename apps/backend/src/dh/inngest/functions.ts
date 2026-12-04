import { inngest, notifySearchRun, notifyWorker } from "./client";
import { computeInsight } from "@/dh/lib/humanReview/insights";
import { currentSeason, salesSettingsOf } from "@/dh/lib/crm/sales";
import { formatDate, todayKst } from "@/dh/lib/crm/engagement";
import {
  executeCompanyResearchTask,
  markCompanyResearchFailed,
  queuedCompanyResearchTaskIds,
} from "./companyResearch";
import {
  executeFitAssessmentTask,
  markFitAssessmentFailed,
  queuedFitAssessmentTaskIds,
} from "./fitAssessment";
import {
  executeContactResearchTask,
  markContactResearchFailed,
  queuedContactResearchTaskIds,
} from "./contactResearch";
import {
  executeDiscoveryTask,
  markDiscoveryFailed,
  queuedDiscoveryTaskIds,
} from "./listupDiscovery";
import {
  advanceSearchRun,
  progressableSearchRunIds,
} from "./searchRunOrchestrator";
import { prisma } from "@/lib/prisma";
import { sendRecontactDigest } from "@/dh/lib/crm/recontactReminder";
import { sendMeetingBriefs } from "@/dh/lib/crm/meetingBrief";
import { collectStartupRecipe } from "./collectStartupRecipe";
import { collectTips } from "./collectTips";
import { pushEngagementToNotion, syncNotionPipelineCron } from "./notionPipeline";

// 01:00 UTC = 10:00 KST. Collection only stages names and descriptions;
// factual research runs independently on its own schedule.
export const collectStartupRecipeDaily = inngest.createFunction(
  { id: "collect-startup-recipe-daily", retries: 2 },
  { cron: "0 1 * * *" },
  async ({ step }) => step.run("collect-startup-recipe", collectStartupRecipe),
);

// 01:30 UTC — StartupRecipe와 겹치지 않게 30분 띄운다.
export const collectTipsDaily = inngest.createFunction(
  { id: "collect-tips-daily", retries: 2 },
  { cron: "30 1 * * *" },
  async ({ step }) => step.run("collect-tips", collectTips),
);

// 매 분기 첫날 00:00 UTC(09:00 KST)에 답장 온 곳의 특징을 다시 계산해 배정 순서·초안 예시를 바꾼다(insights.ts).
export const quarterlyOutreachInsight = inngest.createFunction(
  { id: "quarterly-outreach-insight", retries: 2 },
  { cron: "0 0 1 1,4,7,10 *" },
  async ({ step }) =>
    step.run("compute-insight", async () => {
      const settings = salesSettingsOf(await prisma.salesSetting.findUnique({ where: { id: "default" } }));
      const today = formatDate(todayKst(new Date()))!;
      const row = await computeInsight(currentSeason(today, settings));
      return { id: row.id, sent: row.sent, replied: row.replied, weights: row.weights };
    }),
);

export const processListupTask = inngest.createFunction(
  {
    id: "process-listup-task",
    retries: 2,
    // 11시에 꺼낸 조사가 한꺼번에 Gemini를 부르면 할당량 초과로 실패가 몰린다.
    // Inngest 요금제 상한이 5라 그보다 크게 두면 배포 때 함수 등록(PUT /api/inngest)이 400으로 거절된다.
    concurrency: { limit: 5 },
    onFailure: async ({ event, error }) => {
      // 실패 이벤트(inngest/function.failed)는 원래 이벤트를 data.event에 담아 준다.
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) {
        const task = await prisma.researchTask.findUnique({
          where: { id: taskId },
          select: { searchRunId: true, pipeline: true },
        });
        if (task?.pipeline === "legacy") {
          await Promise.all([
            markDiscoveryFailed(taskId, error.message),
            markCompanyResearchFailed(taskId, error.message),
            markFitAssessmentFailed(taskId, error.message),
            markContactResearchFailed(taskId, error.message),
          ]);
          if (task.searchRunId) await notifySearchRun(task.searchRunId);
        } else if (task?.pipeline === "human_review") {
          await markCompanyResearchFailed(taskId, error.message);
        }
      }
    },
  },
  { event: "listup/task.queued" },
  async ({ event, step }) => {
    const taskId = (event.data as { taskId: string }).taskId;
    const eventId = event.id;
    if (!eventId) throw new Error("Inngest event id is required.");
    // `event.id` remains stable across Inngest retries. A separately emitted
    // event gets a different id and is therefore ignored while this task runs.
    return step.run("process-task", async () => {
      const task = await prisma.researchTask.findUnique({
        where: { id: taskId },
        select: { type: true, searchRunId: true, pipeline: true },
      });
      const result =
        task?.pipeline === "human_review" && task.type === "company_research"
          ? await executeCompanyResearchTask(taskId, eventId)
          : task?.pipeline !== "legacy"
            ? { ignored: true }
            : task.type === "company_discovery"
          ? await executeDiscoveryTask(taskId, eventId)
          : task?.type === "company_research"
            ? await executeCompanyResearchTask(taskId, eventId)
            : task?.type === "fit_assessment"
              ? await executeFitAssessmentTask(taskId, eventId)
              : task?.type === "contact_research"
                ? await executeContactResearchTask(taskId, eventId)
                : { ignored: true };
      if (task?.pipeline === "legacy" && task.searchRunId)
        await notifySearchRun(task.searchRunId);
      return result;
    });
  },
);

export const progressListupSearchRun = inngest.createFunction(
  { id: "progress-listup-search-run", retries: 2 },
  { event: "listup/search-run.progressed" },
  async ({ event, step }) => {
    const searchRunId = (event.data as { searchRunId: string }).searchRunId;
    return step.run("advance-search-run", () => advanceSearchRun(searchRunId));
  },
);

export const reconcileQueuedListupTasks = inngest.createFunction(
  { id: "reconcile-queued-listup-tasks" },
  { cron: "*/5 * * * *" },
  async ({ step }) => {
    const queued = await step.run("find-queued-listup-work", async () => {
      const [discoveryTaskIds, researchTaskIds, fitTaskIds, contactTaskIds] =
        await Promise.all([
          queuedDiscoveryTaskIds(),
          queuedCompanyResearchTaskIds(),
          queuedFitAssessmentTaskIds(),
          queuedContactResearchTaskIds(),
        ]);
      return {
        taskIds: [
          ...discoveryTaskIds,
          ...researchTaskIds,
          ...fitTaskIds,
          ...contactTaskIds,
        ],
        searchRunIds: await progressableSearchRunIds(),
      };
    });
    await step.run("notify-queued-listup-work", () =>
      Promise.all([
        ...queued.taskIds.map(notifyWorker),
        ...queued.searchRunIds.map(notifySearchRun),
      ]),
    );
    return {
      taskCount: queued.taskIds.length,
      searchRunCount: queued.searchRunIds.length,
    };
  },
);

// 하루에 꺼내는 조사 건수. Cloud Run 환경 변수로 바꾸고, 없거나 잘못된 값이면 200건.
export function humanReviewResearchDailyLimit(
  raw = process.env.HUMAN_REVIEW_RESEARCH_DAILY_LIMIT,
) {
  const value = Number(raw);
  return raw?.trim() && Number.isInteger(value) && value >= 0 ? value : 200;
}

export const queueHumanReviewResearch = inngest.createFunction(
  { id: "queue-human-review-research", retries: 2 },
  { cron: "0 2 * * *" },
  async ({ step }) => {
    if (process.env.HUMAN_REVIEW_PIPELINE_ENABLED !== "true") return { disabled: true };
    // 대협 설정의 파이프라인 수도꼭지: 조사 보류면 꺼내지 않고, 하루 한도를 정했으면 그 수만큼.
    const valve = await step.run("read-research-valve", () =>
      prisma.collectionIntakeControl.findUnique({
        where: { id: "dh" },
        select: { researchPaused: true, researchDailyLimit: true },
      }),
    );
    if (valve?.researchPaused) return { paused: true };
    const limit = valve?.researchDailyLimit ?? humanReviewResearchDailyLimit();
    if (!limit) return { taskCount: 0 };
    const taskIds = await step.run("find-human-review-research", () =>
      queuedCompanyResearchTaskIds(limit, "human_review"),
    );
    await step.run("notify-human-review-research", () =>
      Promise.all(taskIds.map(notifyWorker)),
    );
    return { taskCount: taskIds.length };
  },
);

// 00:00 UTC = 09:00 KST: 오늘 재연락하기로 한 기업을 대외협력팀장에게 슬랙 DM(recontactReminder.ts).
export const recontactDigestDaily = inngest.createFunction(
  { id: "recontact-digest-daily", retries: 2 },
  { cron: "0 0 * * *" },
  async ({ step }) => step.run("send-recontact-digest", () => sendRecontactDigest()),
);

// 00:00 UTC = 09:00 KST: 오늘 미팅이 있는 대협 팀원에게 시각·기업·사전조사 페이지를 슬랙 DM(meetingBrief.ts).
export const meetingBriefDaily = inngest.createFunction(
  { id: "dh-meeting-brief-daily", retries: 1 },
  { cron: "0 0 * * *" },
  async ({ step }) => step.run("send-meeting-briefs", () => sendMeetingBriefs()),
);

export const inngestFunctions = [
  recontactDigestDaily,
  meetingBriefDaily,
  collectStartupRecipeDaily,
  collectTipsDaily,
  queueHumanReviewResearch,
  processListupTask,
  progressListupSearchRun,
  reconcileQueuedListupTasks,
  pushEngagementToNotion,
  syncNotionPipelineCron,
  quarterlyOutreachInsight,
];
