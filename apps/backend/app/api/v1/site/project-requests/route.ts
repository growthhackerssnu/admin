import { withApiHandler } from "@/hr/lib/apiHandler";
import { requireReviewer } from "@/hr/lib/auth";
import { successBody } from "@/hr/lib/errors";
import { loadProjectRequests } from "@/pr/projectRequests";

// GET /api/v1/site/project-requests — 공개 소개 수정 요청 목록(최신순, 처리한 것 포함). 관리자·PR팀만.
// 올리는 곳은 POST /whitepapers/:id/public-intro, 처리는 ./[id]/approve·reject.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireReviewer(member);
  return { body: successBody({ requests: await loadProjectRequests() }, requestId) };
});
