import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { closeSession, openSession } from "@/hr/lib/recruitForm";

// POST /api/v1/apply/session { email, code } — 코드 확인, 세션 토큰과 내 지원서. DELETE — 나가기.
export const POST = withPublicApiHandler(async (req, { requestId }) => ({ body: successBody(await openSession(await req.json().catch(() => ({}))), requestId) }));
export const DELETE = withPublicApiHandler(async (req, { requestId }) => ({ body: successBody(await closeSession(req.headers.get("authorization")), requestId) }));
