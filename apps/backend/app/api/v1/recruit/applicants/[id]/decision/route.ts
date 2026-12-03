import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveDecision } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/applicants/:id/decision — 최종 결정 { decision: "서류 불합격" | "면접 불합격" | "최종 합격" | null }. 관리자와 HR 팀장만.
export const PUT = withApiHandler<{ id: string }>(async (req, { member, requestId, params }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveDecision(params.id, await req.json().catch(() => null)), requestId) };
});
