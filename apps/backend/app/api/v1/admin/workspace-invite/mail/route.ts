import { withApiHandler } from "@/portal/lib/apiHandler";
import { canInviteMembers } from "@/portal/lib/auth";
import { ApiError, successBody } from "@/portal/lib/errors";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { inviteMailInput, loadInviteMail, MAIL_FIELDS, saveInviteMail } from "@/portal/lib/workspaceInvite";

function requireInviter(member: MemberWithOpsRoles) {
  if (!canInviteMembers(member)) throw new ApiError("FORBIDDEN", "관리자와 HR 팀장만 초대 메일을 고칠 수 있습니다.");
}

// GET /api/v1/admin/workspace-invite/mail — Slack 초대 메일 문구와 쓸 수 있는 자리 이름.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireInviter(member);
  return { body: successBody({ ...(await loadInviteMail()), fields: MAIL_FIELDS }, requestId) };
});

// PUT /api/v1/admin/workspace-invite/mail { subject, body }
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireInviter(member);
  const parsed = inviteMailInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  await saveInviteMail(parsed.data);
  return { body: successBody({ ...parsed.data, fields: MAIL_FIELDS }, requestId) };
});
