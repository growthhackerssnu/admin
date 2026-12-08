import { actorName } from "@/portal/lib/actor";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { requireReviewer } from "@/hr/lib/auth";
import { successBody } from "@/hr/lib/errors";
import { reviewProjectRequest } from "@/pr/projectRequests";

// 승인하면 공개 소개 초안에 들어간다(공개는 /pr/publish). 응답의 record로 /pr 화면이 편집 중인 목록도 맞춘다.
export const POST = withApiHandler<{ id: string }>(async (_req, { member, params, requestId }) => {
  requireReviewer(member);
  const request = await reviewProjectRequest(params.id, "approved", actorName(member));
  return { body: successBody(request, requestId) };
});
