import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { removeQuestData, requireRecruitSettingsEditor, uploadQuestData } from "@/hr/lib/recruit";

// 퀘스트 데이터(노트북 실행용, 관리자와 HR 팀장만). POST multipart "file" + "track"(DA | DS | 빈 값=공통), DELETE { path }.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const track = form?.get("track");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 파일을 고르세요.");
  return { status: 201, body: successBody(await uploadQuestData(file, track === "DA" || track === "DS" ? track : null), requestId) };
});
export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await removeQuestData(await req.json().catch(() => null)), requestId) };
});
