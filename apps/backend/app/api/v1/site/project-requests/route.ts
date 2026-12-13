import { withApiHandler } from "@/hr/lib/apiHandler";
import { requireReviewer } from "@/hr/lib/auth";
import { successBody } from "@/hr/lib/errors";
import { canReviewProjectRequests, loadProjectRequests } from "@/pr/projectRequests";
import { memberPeople } from "@/hr/lib/memberPhotos";

// GET /api/v1/site/project-requests — 공개 소개 수정 요청 목록(최신순, 처리한 것 포함). 관리자·PR팀만.
// 올리는 곳은 POST /whitepapers/:id/public-intro, 처리는 ./[id]/approve·reject(관리자·PR 팀장만 — canReview로 화면이 버튼을 숨긴다).
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireReviewer(member);
  const requests = await loadProjectRequests();
  // 요청자 이름 옆 사진·프로필 링크(저장된 회원 ID로 찾는다).
  const people = await memberPeople(requests.map((r) => r.requestedById));
  return {
    body: successBody(
      {
        requests: requests.map((r) => ({
          ...r,
          requestedByPersonId: people.get(r.requestedById)?.personId ?? null,
          requestedByPhoto: people.get(r.requestedById)?.photo ?? null,
        })),
        canReview: canReviewProjectRequests(member),
      },
      requestId,
    ),
  };
});
