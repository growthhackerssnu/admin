import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { removeMaterial, requireRecruitSettingsEditor, saveScript, uploadInterviewDoc } from "@/hr/lib/recruit";

// 면접 대본·자료(관리자와 HR 팀장만).
// POST multipart "file": .docx는 대본(마크다운으로 바꿔 덮어씀), 그 밖의 파일은 면접 자료로 더한다.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 파일을 고르세요.");
  return { status: 201, body: successBody(await uploadInterviewDoc(file), requestId) };
});

// PUT { markdown } — 대본을 직접 고친다.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveScript(await req.json().catch(() => null)), requestId) };
});

// DELETE { path } — 면접 자료 하나를 지운다.
export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await removeMaterial(await req.json().catch(() => null)), requestId) };
});
