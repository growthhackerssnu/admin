import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitSettingsEditor, saveDriveLink, syncDriveLink } from "@/hr/lib/recruit";

// 드라이브 연결(관리자와 HR 팀장만). PUT { key, url | null } 붙이기/떼기, POST { key } 지금 가져오기.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await saveDriveLink(await req.json().catch(() => null)), requestId) };
});
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireRecruitSettingsEditor(member);
  return { body: successBody(await syncDriveLink(await req.json().catch(() => null)), requestId) };
});
