import { withApiHandler } from "@/portal/lib/apiHandler";
import { successBody } from "@/portal/lib/errors";
import { getNotificationCounts } from "@/portal/lib/notifications";

// GET /me/notifications — 사이드바 화면별 알림 개수({ counts: { nut: 3, approvals: 1 } }).
// 모든 role이 부른다(알럼나이는 보통 빈 값). 다른 권한으로 보기(X-View-As)는 인증에서 이미 반영된다.
export const GET = withApiHandler(async (_req, { member, requestId }) => ({
  body: successBody({ counts: await getNotificationCounts(member) }, requestId),
}));
