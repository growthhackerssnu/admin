import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { savePlan, requireRecruitSettingsEditor } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/interview-plan — 면접 배정(apps/backend/src/hr/lib/recruit.ts). 관리자와 HR 팀장만.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await savePlan(await req.json().catch(() => null)), requestId) };
});
