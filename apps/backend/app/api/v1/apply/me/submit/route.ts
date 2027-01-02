import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { sessionForm, submitForm } from "@/hr/lib/recruitForm";

// POST /api/v1/apply/me/submit { version } — 저장된 내용을 제출한다(다시 제출 포함).
export const POST = withPublicApiHandler(async (req, { requestId }) => {
  const formId = await sessionForm(req.headers.get("authorization"));
  return { body: successBody(await submitForm(formId, await req.json().catch(() => ({}))), requestId) };
});
