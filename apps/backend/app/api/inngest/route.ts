import { serve } from "inngest/next";
import { inngest } from "@/dh/inngest/client";
import { inngestFunctions } from "@/dh/inngest/functions";
import { cohortSwitchFn, quarterSwitchCron, interviewBriefCron, mailTriageCron, memberEventsCleanupCron, recruitMailCron, scheduledSendCron, scheduledSendDue, syncNotionMembersCron } from "@/portal/inngest";
import { recruitAiGradeFn } from "@/hr/lib/recruitAi";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [...inngestFunctions, syncNotionMembersCron, cohortSwitchFn, quarterSwitchCron, mailTriageCron, scheduledSendCron, scheduledSendDue, recruitMailCron, recruitAiGradeFn, interviewBriefCron, memberEventsCleanupCron],
});
