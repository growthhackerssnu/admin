import { actorName } from "@/portal/lib/actor";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireProjectReviewer, reviewProjectRequest } from "@/pr/projectRequests";

// 관리자·PR 팀장만. 승인하면 바로 홈페이지·프로젝트 앱에 공개된다(초안·공개 단계를 거치지 않는다).
// ?version: 화면이 본 내용의 버전. 그 뒤에 누가 고쳤으면 승인하지 않는다.
// 응답의 record로 /pr 화면이 편집 중인 목록도 맞춘다.
export const POST = withApiHandler<{ id: string }>(async (req, { member, params, requestId }) => {
  requireProjectReviewer(member);
  const request = await reviewProjectRequest(params.id, "approved", actorName(member), undefined, req.nextUrl.searchParams.get("version"));
  return { body: successBody(request, requestId) };
});
