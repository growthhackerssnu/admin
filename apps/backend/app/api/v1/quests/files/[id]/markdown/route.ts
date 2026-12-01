import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { getQuestMarkdown } from "@/hr/lib/questMarkdown";
import { requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests/files/:id/markdown — 이전 기수 퀘스트를 참고용 마크다운으로(src/hr/lib/questMarkdown.ts).
// 바꾸지 못하면 { markdown: null, message }. 목록에 있는 id만 허용한다.
export const GET = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireQuestAccess(member);
  return { body: successBody(await getQuestMarkdown(params.id), requestId) };
});
