import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { assertEditable, letterPatch, parseOr400, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

type P = { ownerPageId: string; letterId: string };

async function mineOrThrow(member: Parameters<typeof treeViewer>[0], params: P) {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  const row = await prisma.treeLetter.findFirst({ where: { id: params.letterId, ownerPageId: owner.notionPageId, deletedAt: null } });
  assertEditable(row, viewer);
  return row!;
}

// PATCH /api/v1/trees/:ownerPageId/letters/:letterId — 쓴 사람이 공개 전에 고친다(내용·편지지·모양·자리).
export const PATCH = withApiHandler<P>(async (req, { member, params, requestId }) => {
  const row = await mineOrThrow(member, params);
  const input = parseOr400(letterPatch, await req.json().catch(() => null));
  await prisma.treeLetter.update({
    where: { id: row.id },
    data: { wrap: input.wrap, paper: input.paper, body: input.body, posX: input.x, posY: input.y },
  });
  return { body: successBody({ ok: true }, requestId) };
});

// DELETE — 쓴 사람이 공개 전에 뗀다(deleted_at만 채운다).
export const DELETE = withApiHandler<P>(async (_req, { member, params, requestId }) => {
  const row = await mineOrThrow(member, params);
  await prisma.treeLetter.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
  return { body: successBody({ ok: true }, requestId) };
});
