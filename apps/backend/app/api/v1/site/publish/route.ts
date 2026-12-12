import { actorName } from "@/portal/lib/actor";
import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { successBody } from "@/nut/lib/errors";
import { parseBody } from "@/nut/lib/respond";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { siteEditAccess } from "@/pr/site";
import { discardDraft, listHistory, publishDraft, restoreHistory, sitePublishAccess } from "@/pr/sitePublish";

// /pr/publish — 초안 공개·되돌리기(POST)는 관리자·PR 팀장만, 공개 기록 보기(GET)·초안 버리기(DELETE)는 PR팀 전체.
const access = {
  allow: (member: MemberWithOpsRoles, method: string) =>
    method === "POST" ? sitePublishAccess.allow(member) : siteEditAccess.allow(member),
  message: sitePublishAccess.message,
};

export const GET = withApiHandler(async (_req, { requestId }) => ({ body: successBody({ history: await listHistory() }, requestId) }), access);

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.union([z.object({ action: z.literal("publish") }), z.object({ action: z.literal("restore"), id: z.string().min(1) })]),
  );
  if (body.action === "publish") await publishDraft(actorName(member));
  else await restoreHistory(body.id, actorName(member));
  return { body: successBody({ history: await listHistory() }, requestId) };
}, access);

export const DELETE = withApiHandler(async (_req, { requestId }) => {
  await discardDraft();
  return { body: successBody({ ok: true }, requestId) };
}, access);
