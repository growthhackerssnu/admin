import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveSetting } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/settings — 모집 기수(운영 기수 + 1)의 서류 비중·인원·평가 항목. 관리자와 HR 팀장만.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveSetting(await req.json().catch(() => null)), requestId) };
});
