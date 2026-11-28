import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { warmQuestContent } from "@/hr/lib/questContent";
import { canEditQuests, listDrafts } from "@/hr/lib/questDrafts";
import { listQuests, requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests — HR 퀘스트 보관함 목록. 드라이브에서 기수별 서류·면접 퀘스트를 읽어
// 최신 기수부터 준다(10분 캐시). 지원자 자료를 거르는 규칙은 src/hr/lib/quests.ts 머리말.
// 목록을 주면서 아직 안 바꾼 파일을 뒤에서 읽기용으로 바꿔 둔다(questContent.ts).
// 앱에서 작성한 퀘스트(drafts, 본문 제외)와 지금 사람이 작성할 수 있는지(canEdit)도 같이 준다.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireQuestAccess(member);
  const [quests, drafts] = await Promise.all([
    listQuests(),
    // 표가 아직 없을 때(마이그레이션 적용 전)도 드라이브 목록은 보이게 한다.
    listDrafts().catch((err) => {
      console.error(`[${requestId}] quest drafts`, err instanceof Error ? err.message : err);
      return null;
    }),
  ]);
  warmQuestContent(quests.flatMap((g) => g.files));
  return { body: successBody({ quests, drafts: drafts ?? [], canEdit: drafts !== null && canEditQuests(member) }, requestId) };
});
