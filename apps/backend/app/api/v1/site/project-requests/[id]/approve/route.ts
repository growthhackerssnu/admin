import { actorName } from "@/portal/lib/actor";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireProjectReviewer, reviewProjectRequest } from "@/pr/projectRequests";

// 관리자·PR 팀장만. 승인하면 바로 홈페이지·프로젝트 앱에 공개된다(초안·공개 단계를 거치지 않는다).
// 응답의 record로 /pr 화면이 편집 중인 목록도 맞춘다.
export const POST = withApiHandler<{ id: string }>(async (_req, { member, params, requestId }) => {
  requireProjectReviewer(member);
  const request = await reviewProjectRequest(params.id, "approved", actorName(member));
  return { body: successBody(request, requestId) };
});
