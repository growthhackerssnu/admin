import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { applicantDetail, requireRecruitAccess, requireRecruitEditor, saveScore } from "@/hr/lib/recruit";

// GET /api/v1/recruit/applicants/:id — 지원 메일(본문·첨부 서명 URL 1시간)과 채점자별 점수.
export const GET = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireRecruitAccess(member);
  return { body: successBody(await applicantDetail(member, params.id), requestId) };
});

// PUT — 내 점수 저장 { stage, scores: { 항목 id: 점수 }, comment }. 관리자·HR팀만.
export const PUT = withApiHandler<{ id: string }>(async (req, { member, requestId, params }) => {
  requireRecruitEditor(member);
  return { body: successBody(await saveScore(member, params.id, await req.json().catch(() => null)), requestId) };
});
