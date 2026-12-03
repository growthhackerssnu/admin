import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitEditor, saveSetting } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/settings — 기수별 서류·면접 비중과 평가 항목. 없는 기수면 새로 만든다(가장 큰 기수가 지금 기수).
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitEditor(member);
  return { body: successBody(await saveSetting(await req.json().catch(() => null)), requestId) };
});
