import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { autoInterviews, requireRecruitSettingsEditor } from "@/hr/lib/recruit";

// POST /api/v1/recruit/interviews/auto — 면접 배정(apps/backend/src/hr/lib/recruit.ts). 관리자와 HR 팀장만.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await autoInterviews(await req.json().catch(() => null)), requestId) };
});
