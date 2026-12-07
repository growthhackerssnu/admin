import { serve } from "inngest/next";
import { inngest } from "@/dh/inngest/client";
import { inngestFunctions } from "@/dh/inngest/functions";
import { interviewBriefCron, mailTriageCron, memberEventsCleanupCron, recruitMailCron, scheduledSendCron, scheduledSendDue, syncNotionMembersCron } from "@/portal/inngest";
import { recruitAiGradeFn } from "@/hr/lib/recruitAi";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [...inngestFunctions, syncNotionMembersCron, mailTriageCron, scheduledSendCron, scheduledSendDue, recruitMailCron, recruitAiGradeFn, interviewBriefCron, memberEventsCleanupCron],
});
