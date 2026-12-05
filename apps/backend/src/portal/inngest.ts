import { inngest } from "@/dh/inngest/client";
import { syncNotionMembers } from "@/portal/lib/notionMemberSync";
import { triageInbox } from "@/dh/lib/mailTriage";
import { sendDueScheduled } from "@/dh/lib/humanReview/emailSend";
import { syncRecruitMail } from "@/hr/lib/recruit";
import { sendInterviewBriefs } from "@/hr/lib/interviewBrief";
import { sendBirthdayDms } from "@/hr/lib/birthdayDm";

// 10분마다 노션 People DB와 회원·운영팀 직책을 맞춘다(notionMemberSync.ts). 노션에는 바뀐 걸
// 알려주는 쪽이 없어서 주기적으로 읽는다 — 300여 명이라 노션 호출은 한 번에 서너 번이다.
export const syncNotionMembersCron = inngest.createFunction(
  { id: "portal-sync-notion-members", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/10 * * * *" },
  async ({ step }) => step.run("sync-notion-members", () => syncNotionMembers()),
);

// admin@ghsnu.com 받은편지함에서 대외협력 수주 메일을 골라 슬랙에 올린다(dh/lib/mailTriage). 5분마다, 한 번에 하나만.
export const mailTriageCron = inngest.createFunction(
  { id: "dh-mail-triage", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/5 * * * *" },
  async ({ step }) => step.run("triage-inbox", () => triageInbox()),
);

// 대협 '메일 보내기' 예약: 시각이 된 것을 보낸다(1분마다, 한 번에 하나만).
export const scheduledSendCron = inngest.createFunction(
  { id: "dh-scheduled-send", retries: 0, concurrency: { limit: 1 } },
  { cron: "* * * * *" },
  async ({ step }) => step.run("send-due", () => sendDueScheduled()),
);

// HR 지원자 검토: recruit@ghsnu.com 지원 메일을 가져와 지원자별로 묶는다(hr/lib/recruit.ts). 10분마다, 한 번에 하나만.
export const recruitMailCron = inngest.createFunction(
  { id: "hr-recruit-mail", retries: 1, concurrency: { limit: 1 } },
  { cron: "*/10 * * * *" },
  async ({ step }) => step.run("sync-recruit-mail", () => syncRecruitMail()),
);

// 00:00 UTC = 09:00 KST: 오늘 면접이 있는 면접관에게 내 면접 시각·지원자 링크를 슬랙 DM(hr/lib/interviewBrief.ts).
export const interviewBriefCron = inngest.createFunction(
  { id: "hr-interview-brief-daily", retries: 1 },
  { cron: "0 0 * * *" },
  async ({ step }) => step.run("send-interview-briefs", () => sendInterviewBriefs()),
);

// 23:30 UTC = 08:30 KST: 오늘 생일인 활동 회원이 있으면 당사자 빼고 모든 활동 회원에게 슬랙 DM(hr/lib/birthdayDm.ts).
export const birthdayDmCron = inngest.createFunction(
  { id: "hr-birthday-dm-daily", retries: 1 },
  { cron: "30 23 * * *" },
  async ({ step }) => step.run("send-birthday-dms", () => sendBirthdayDms()),
);
