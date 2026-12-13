import { actorName } from "@/portal/lib/actor";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { successBody } from "@/nut/lib/errors";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { siteEditAccess } from "@/pr/site";
import { sitePublishAccess } from "@/pr/sitePublish";
import { promoteStaging, stagingStatus } from "@/pr/staging";

// /pr/publish의 코드 변경 목록·반영 — 보기는 PR팀 전체, 운영 반영(POST)은 관리자·PR 팀장만.
const access = {
  allow: (member: MemberWithOpsRoles, method: string) =>
    method === "POST" ? sitePublishAccess.allow(member) : siteEditAccess.allow(member),
  message: "운영 반영은 관리자와 PR 팀장만 할 수 있습니다.",
};

export const GET = withApiHandler(
  async (_req, { member, requestId }) => ({
    body: successBody({ ...(await stagingStatus()), canPromote: sitePublishAccess.allow(member) }, requestId),
  }),
  access,
);

export const POST = withApiHandler(async (_req, { member, requestId }) => {
  const result = await promoteStaging(actorName(member));
  return { body: successBody({ ...(await stagingStatus()), canPromote: true, result }, requestId) };
}, access);
