import { withApiHandler } from "@/portal/lib/apiHandler";
import { successBody } from "@/portal/lib/errors";
import { removeLink } from "@/opsTasks/tasks";

// 팀 홈 "자료" 링크 지우기.
export const DELETE = withApiHandler<{ linkId: string }>(async (_req, { member, requestId, params }) => {
  const { linkId } = await params;
  await removeLink(member, linkId);
  return { body: successBody({ id: linkId }, requestId) };
});
