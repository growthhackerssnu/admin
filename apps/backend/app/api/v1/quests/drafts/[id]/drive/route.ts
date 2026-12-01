import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireQuestEditor, uploadToDrive } from "@/hr/lib/questDrafts";

// POST /api/v1/quests/drafts/:id/drive — 구글 문서로 드라이브에 올린다. 서비스 계정에 HR 폴더
// 편집자 권한이 없으면 403과 "내려받아 직접 올려 주세요" 안내를 준다.
export const POST = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireQuestEditor(member);
  return { body: successBody(await uploadToDrive(params.id), requestId) };
});
