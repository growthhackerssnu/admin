import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { canPurgeRecruit, purgeCohort, requireRecruitAccess } from "@/hr/lib/recruit";

// POST /api/v1/recruit/purge { cohort } — 그 기수 리크루팅 기록(지원자·메일·첨부·점수·면접 일정·결정)을 모두 지운다. 관리자와 HR 팀장만.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitAccess(member);
  if (!canPurgeRecruit(member)) throw new ApiError("FORBIDDEN", "리크루팅 기록 삭제는 HR 팀장·관리자만 할 수 있습니다.");
  return { body: successBody(await purgeCohort(await req.json().catch(() => null)), requestId) };
});
