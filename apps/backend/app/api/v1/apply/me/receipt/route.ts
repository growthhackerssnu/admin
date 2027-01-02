import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { resendReceipt, sessionForm } from "@/hr/lib/recruitForm";

// POST /api/v1/apply/me/receipt — 접수 확인 메일이 안 나갔을 때 다시 보낸다.
export const POST = withPublicApiHandler(async (req, { requestId }) => ({ body: successBody(await resendReceipt(await sessionForm(req.headers.get("authorization"))), requestId) }));
