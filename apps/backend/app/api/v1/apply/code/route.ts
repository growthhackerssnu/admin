import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { sendCode } from "@/hr/lib/recruitForm";

// POST /api/v1/apply/code { email } — 인증 코드를 메일로 보낸다.
export const POST = withPublicApiHandler(async (req, { requestId }) => {
  // Cloud Run은 실제 접속 주소를 X-Forwarded-For 맨 뒤에 붙인다(앞쪽은 보내는 쪽이 꾸밀 수 있다).
  const ip = req.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "unknown";
  return { body: successBody(await sendCode(await req.json().catch(() => ({})), ip), requestId) };
});
