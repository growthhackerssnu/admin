import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { addAttachment, requireQuestEditor } from "@/hr/lib/questDrafts";

// POST /api/v1/quests/drafts/:id/attachments — multipart "file" 하나를 비공개 버킷에 올리고
// 첨부 정보와 서명 URL을 준다. 편집 화면이 본문에 ![](att:<id>) 또는 [이름](att:<id>)을 넣는다.
export const POST = withApiHandler<{ id: string }>(async (req, { member, requestId, params }) => {
  requireQuestEditor(member);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 파일을 고르세요.");
  return { status: 201, body: successBody(await addAttachment(params.id, file), requestId) };
});
