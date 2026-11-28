import { withApiHandler } from "@/hr/lib/apiHandler";
import { requireReviewer } from "@/hr/lib/auth";
import { successBody } from "@/hr/lib/errors";
import { reviewProjectRequest } from "@/pr/projectRequests";

// 승인하면 바로 공개 소개 목록에 들어간다. 응답의 record로 /pr 화면이 편집 중인 목록도 맞춘다.
export const POST = withApiHandler<{ id: string }>(async (_req, { member, params, requestId }) => {
  requireReviewer(member);
  const request = await reviewProjectRequest(params.id, "approved", member.displayName);
  return { body: successBody(request, requestId) };
});
