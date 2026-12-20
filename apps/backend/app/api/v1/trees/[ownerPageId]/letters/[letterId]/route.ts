import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { assertEditable, letterPatch, parseOr400, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

type P = { ownerPageId: string; letterId: string };

async function mineOrThrow(member: Parameters<typeof treeViewer>[0], params: P, { anyTime = false } = {}) {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  const row = await prisma.treeLetter.findFirst({ where: { id: params.letterId, ownerPageId: owner.notionPageId, deletedAt: null } });
  assertEditable(row, viewer, owner.revealAt, new Date(), { anyTime });
  return row!;
}

// PATCH /api/v1/trees/:ownerPageId/letters/:letterId — 쓴 사람이 공개 전에 고친다(내용·편지지·모양·자리).
export const PATCH = withApiHandler<P>(async (req, { member, params, requestId }) => {
  const row = await mineOrThrow(member, params);
  const input = parseOr400(letterPatch, await req.json().catch(() => null));
  await prisma.treeLetter.update({
    where: { id: row.id },
    data: { wrap: input.wrap, paper: input.paper, body: input.body, signature: input.signature === undefined ? undefined : input.signature || null, posX: input.x, posY: input.y },
  });
  return { body: successBody({ ok: true }, requestId) };
});

// DELETE — 쓴 사람이 언제든(트리가 열린 뒤에도) 삭제한다(deleted_at만 채운다, Jay 2026-12-17).
export const DELETE = withApiHandler<P>(async (_req, { member, params, requestId }) => {
  const row = await mineOrThrow(member, params, { anyTime: true });
  await prisma.treeLetter.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
  return { body: successBody({ ok: true }, requestId) };
});
