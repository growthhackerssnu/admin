import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitEditor, syncRecruitMail } from "@/hr/lib/recruit";

// POST /api/v1/recruit/sync — 10분 주기를 기다리지 않고 지금 지원 메일을 가져온다.
export const POST = withApiHandler(async (_req, { member, requestId }) => {
  requireRecruitEditor(member);
  return { body: successBody(await syncRecruitMail(), requestId) };
});
