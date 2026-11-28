import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { warmQuestContent } from "@/hr/lib/questContent";
import { listQuests, requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests — HR 퀘스트 보관함 목록. 드라이브에서 기수별 서류·면접 퀘스트를 읽어
// 최신 기수부터 준다(10분 캐시). 지원자 자료를 거르는 규칙은 src/hr/lib/quests.ts 머리말.
// 목록을 주면서 아직 안 바꾼 파일을 뒤에서 읽기용으로 바꿔 둔다(questContent.ts).
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireQuestAccess(member);
  const quests = await listQuests();
  warmQuestContent(quests.flatMap((g) => g.files));
  return { body: successBody({ quests }, requestId) };
});
