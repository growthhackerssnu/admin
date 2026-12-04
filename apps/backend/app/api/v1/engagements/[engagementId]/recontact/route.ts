import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { parseInput } from "@/dh/lib/crm/engagement";
import { scheduleRecontact } from "@/dh/lib/crm/recontactReminder";

const input = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();

// POST /engagements/{id}/recontact — 재연락 알림 걸기(대협 팀 홈 업무로, 담당자에게). 대외협력 팀원 누구나.
export const POST = withListupApiHandler<{ engagementId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const { date } = parseInput(input, await req.json().catch(() => null), "재연락 날짜를 확인해주세요.");
  await scheduleRecontact(params.engagementId, date, member.id);
  return { body: successBody({ date }) };
});
