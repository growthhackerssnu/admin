import { inngest, SCHEDULED_SEND_EVENT } from "@/dh/inngest/client";
import { COHORT_SWITCH_EVENT, runCohortSwitch, runQuarterSwitch } from "@/portal/lib/cohortSwitch";
import { syncNotionMembers } from "@/portal/lib/notionMemberSync";
import { triageInbox } from "@/dh/lib/mailTriage";
import { sendDueScheduled } from "@/dh/lib/humanReview/emailSend";
import { syncRecruitMail } from "@/hr/lib/recruit";
import { sendInterviewBriefs } from "@/hr/lib/interviewBrief";
import { deleteOldMemberEvents } from "@/portal/lib/memberEvents";

// 주기 작업은 step.run으로 감싸지 않는다 — 단계가 하나면 Inngest 실행 횟수만 두 배가 된다(dh/inngest/functions.ts 참고).

// 10분마다 노션 People DB와 회원·운영팀 직책을 맞춘다(notionMemberSync.ts). 노션에는 바뀐 걸
// 알려주는 쪽이 없어서 주기적으로 읽는다 — 300여 명이라 노션 호출은 한 번에 서너 번이다.
export const syncNotionMembersCron = inngest.createFunction(
  { id: "portal-sync-notion-members", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/10 * * * *" },
  () => syncNotionMembers(),
);

// 운영 기수를 바꾸면 Notion 보기 필터와 회의록 템플릿을 새 기수로(cohortSwitch.ts). 1분 남짓 걸려 응답 뒤에 돈다.
export const cohortSwitchFn = inngest.createFunction(
  { id: "portal-cohort-switch", retries: 2, concurrency: { limit: 1 } },
  { event: COHORT_SWITCH_EVENT },
  ({ event }) => runCohortSwitch(event.data.from as number, event.data.to as number),
);

// 분기 첫날 00:10(한국 시간), Notion 보기의 분기 필터를 새 분기로(cohortSwitch.ts).
export const quarterSwitchCron = inngest.createFunction(
  { id: "portal-quarter-switch", retries: 2, concurrency: { limit: 1 } },
  { cron: "TZ=Asia/Seoul 10 0 1 1,4,7,10 *" },
  () => runQuarterSwitch(),
);

// admin@ghsnu.com 받은편지함에서 대외협력 수주 메일을 골라 슬랙에 올린다(dh/lib/mailTriage). 5분마다, 한 번에 하나만.
export const mailTriageCron = inngest.createFunction(
  { id: "dh-mail-triage", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/5 * * * *" },
  () => triageInbox(),
);

// 대협 '메일 보내기' 예약: 예약할 때 그 시각으로 이벤트를 보내 두고(scheduleSendAt), 그 시각에 한 번 돈다.
// 예약을 바꾸거나 취소해도 앞서 보낸 이벤트는 그대로 오지만, 시각이 된 예약이 없으면 아무것도 안 보낸다.
export const scheduledSendDue = inngest.createFunction(
  { id: "dh-scheduled-send-due", retries: 0, concurrency: { limit: 1 } },
  { event: SCHEDULED_SEND_EVENT },
  () => sendDueScheduled(),
);

// 이벤트를 못 보냈을 때를 대비한 점검(1시간마다). 예전에는 1분마다 돌아 Inngest 실행 횟수의 절반 이상을 썼다.
export const scheduledSendCron = inngest.createFunction(
  { id: "dh-scheduled-send", retries: 0, concurrency: { limit: 1 } },
  { cron: "0 * * * *" },
  () => sendDueScheduled(),
);

// HR 지원자 검토: recruit@ghsnu.com 지원 메일을 가져와 지원자별로 묶는다(hr/lib/recruit.ts). 10분마다, 한 번에 하나만.
export const recruitMailCron = inngest.createFunction(
  { id: "hr-recruit-mail", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/10 * * * *" },
  () => syncRecruitMail(),
);

// 00:00 UTC = 09:00 KST: 오늘 면접이 있는 면접관에게 내 면접 시각·지원자 링크를 슬랙 DM(hr/lib/interviewBrief.ts).
export const interviewBriefCron = inngest.createFunction(
  { id: "hr-interview-brief-daily", retries: 1 },
  { cron: "0 0 * * *" },
  () => sendInterviewBriefs(),
);


// 18:00 UTC = 03:00 KST: 180일 지난 회원 활동 기록을 지운다(portal/lib/memberEvents.ts).
export const memberEventsCleanupCron = inngest.createFunction(
  { id: "portal-member-events-cleanup", retries: 1 },
  { cron: "0 18 * * *" },
  () => deleteOldMemberEvents(),
);
