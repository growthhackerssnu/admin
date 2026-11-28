import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { DraftCreateInput, createDraft, parseInput, requireQuestEditor } from "@/hr/lib/questDrafts";

// POST /api/v1/quests/drafts — 앱에서 새 퀘스트를 만든다. basedOnFileId를 주면 그 드라이브 파일
// (목록에 있는 것만)의 내용을 마크다운으로 옮겨 시작 본문으로 쓴다(src/hr/lib/questDrafts.ts).
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireQuestEditor(member);
  const input = parseInput(DraftCreateInput, await req.json().catch(() => null));
  return { status: 201, body: successBody(await createDraft(member, input), requestId) };
});
