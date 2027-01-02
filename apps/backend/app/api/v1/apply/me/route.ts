import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { loadForm, saveDraft, sessionForm } from "@/hr/lib/recruitForm";

// 내 지원서. 어느 지원서인지는 세션 토큰으로만 정한다. GET — 읽기, PUT { version, draft } — 임시저장.
export const GET = withPublicApiHandler(async (req, { requestId }) => ({ body: successBody(await loadForm(await sessionForm(req.headers.get("authorization"))), requestId) }));
export const PUT = withPublicApiHandler(async (req, { requestId }) => {
  const formId = await sessionForm(req.headers.get("authorization"));
  return { body: successBody(await saveDraft(formId, await req.json().catch(() => ({}))), requestId) };
});
