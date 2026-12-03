import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { saveAvailability, requireRecruitSettingsEditor } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/availability — 면접 배정(apps/backend/src/hr/lib/recruit.ts). 관리자와 HR 팀장만.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveAvailability(await req.json().catch(() => null)), requestId) };
});
