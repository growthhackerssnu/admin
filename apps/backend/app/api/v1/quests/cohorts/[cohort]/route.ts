import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { deleteCohort, requireQuestEditor } from "@/hr/lib/questDrafts";

// DELETE /api/v1/quests/cohorts/:cohort — 앱에서 만든 새 기수의 퀘스트(와 첨부)를 모두 지운다.
// 지난 기수(드라이브 자료가 있는 기수)는 409. 드라이브에 올린 파일은 지우지 않는다. 이미 비었으면 deleted: 0.
export const DELETE = withApiHandler<{ cohort: string }>(async (_req, { member, requestId, params }) => {
  requireQuestEditor(member);
  const cohort = Number(params.cohort);
  if (!Number.isInteger(cohort) || cohort < 1 || cohort > 999) throw new ApiError("VALIDATION_ERROR", "기수를 확인하세요.");
  return { body: successBody(await deleteCohort(cohort), requestId) };
});
