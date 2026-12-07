import { Inngest } from "inngest";

export const inngest = new Inngest({ id: "dhbot" });

export async function notifyWorker(taskId: string) {
  if (process.env.LISTUP_WORKER_ENABLED === "false") return;

  try {
    await inngest.send({ name: "listup/task.queued", data: { taskId } });
  } catch (error) {
    // The reconciler retries queued discovery and company-research tasks when
    // the event service is unavailable.
    console.error("Failed to notify listup worker", error);
  }
}

export async function notifySearchRun(searchRunId: string) {
  if (process.env.LISTUP_WORKER_ENABLED === "false") return;

  try {
    await inngest.send({
      name: "listup/search-run.progressed",
      data: { searchRunId },
    });
  } catch (error) {
    console.error("Failed to notify listup search-run orchestrator", error);
  }
}

export const SCHEDULED_SEND_EVENT = "dh/scheduled-send.due";

// 메일 예약 시각에 portal/inngest.ts scheduledSendDue가 돌게 한다(ts가 미래면 Inngest가 그때 실행한다).
// 보내지 못해도 1시간마다 도는 점검이 보내므로 예약은 실패시키지 않는다.
export async function scheduleSendAt(outreachId: string, at: Date) {
  try {
    await inngest.send({ name: SCHEDULED_SEND_EVENT, data: { outreachId }, ts: at.getTime() });
  } catch (error) {
    console.error("Failed to schedule send event", error);
  }
}
