import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveAssignments } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/assignments — 모집 기수 서류 항목별 채점자 { assignments: { 항목 id: 회원 id[] } }. 관리자와 HR 팀장만.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveAssignments(await req.json().catch(() => null)), requestId) };
});
