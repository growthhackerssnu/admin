import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { canInviteMembers } from "@/portal/lib/auth";
import { ApiError, successBody } from "@/portal/lib/errors";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { inviteStatus, inviteToWorkspace, isLinkAlive, slackLinkInput } from "@/portal/lib/workspaceInvite";

function requireInviter(member: MemberWithOpsRoles) {
  if (!canInviteMembers(member)) throw new ApiError("FORBIDDEN", "관리자와 HR 팀장만 초대할 수 있습니다.");
}

// GET /api/v1/admin/workspace-invite?cohort=21 — 그 기수(생략하면 가장 최근) 회원들이 Slack·드라이브에 들어와 있는지.
export const GET = withApiHandler(async (req, { member, requestId }) => {
  requireInviter(member);
  const cohort = Number(new URL(req.url).searchParams.get("cohort")) || null;
  return { body: successBody(await inviteStatus(cohort), requestId) };
});

const input = z.object({ to: z.enum(["slack", "drive"]), memberIds: z.array(z.string().min(1)).min(1).max(60), link: slackLinkInput.optional() });

// POST /api/v1/admin/workspace-invite { to, memberIds, link? } — 안 들어온 사람만 초대한다(drive: 편집자 추가, slack: 초대 링크 메일).
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireInviter(member);
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  const { to, memberIds, link } = parsed.data;
  if (link && !isLinkAlive(link)) throw new ApiError("VALIDATION_ERROR", "만료일이 지났습니다.");
  return { body: successBody({ results: await inviteToWorkspace(to, memberIds, link) }, requestId) };
});
