import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveInterview } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/interviews/:applicantId — 면접 일시와 면접관 { startsAt, lead, da, ds, staff }(모두 null이면 지움). 관리자와 HR 팀장만.
export const PUT = withApiHandler<{ id: string }>(async (req, { member, requestId, params }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveInterview(params.id, await req.json().catch(() => null)), requestId) };
});
