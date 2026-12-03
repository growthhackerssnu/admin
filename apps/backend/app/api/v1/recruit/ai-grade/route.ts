import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveAiModel } from "@/hr/lib/recruit";
import { startAiGrading } from "@/hr/lib/recruitAi";

// 서류 AI 가채점(관리자와 HR 팀장만). POST { force?, applicantIds? } 시작, PUT { model } 모델 바꾸기.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await startAiGrading(await req.json().catch(() => null)), requestId) };
});
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveAiModel(await req.json().catch(() => null)), requestId) };
});
