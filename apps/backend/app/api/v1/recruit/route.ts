import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { board, requireRecruitAccess } from "@/hr/lib/recruit";

// GET /api/v1/recruit?cohort=N — 지원자 검토 목록(지원자, 단계별 평균, 최종 점수)과 그 기수 설정. 기수를 안 주면 가장 큰 기수.
export const GET = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitAccess(member);
  const cohort = Number(req.nextUrl.searchParams.get("cohort")) || undefined;
  return { body: successBody(await board(member, cohort), requestId) };
});
