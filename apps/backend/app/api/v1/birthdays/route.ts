import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { todaysBirthdays } from "@/hr/lib/birthdays";

// GET /api/v1/birthdays — 오늘(한국 시간) 생일인 acting 회원 [{ notionPageId, name }]. 사진에 파티 모자를 씌운다.
export const GET = withApiHandler(async (_req, { requestId }) => {
  return { body: successBody(await todaysBirthdays(), requestId) };
});
