import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { getQuestContent } from "@/hr/lib/questContent";
import { requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests/files/:id/content — 앱 안에서 읽을 내용. 문서는 마크다운, ipynb는 셀,
// PDF·이미지·그 밖의 파일은 Storage 서명 URL(없으면 null → 프런트가 /quests/files/:id로 받음).
// 목록에 있는 id만 허용한다(src/hr/lib/questContent.ts).
export const GET = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireQuestAccess(member);
  return { body: successBody(await getQuestContent(params.id), requestId) };
});
