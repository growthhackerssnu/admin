import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

// DELETE /api/v1/trees/:ownerPageId/decorations/:decorationId — 붙인 사람이 스티커를 뗀다.
export const DELETE = withApiHandler<{ ownerPageId: string; decorationId: string }>(async (_req, { member, params, requestId }) => {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  const row = await prisma.treeDecoration.findFirst({ where: { id: params.decorationId, ownerPageId: owner.notionPageId, deletedAt: null } });
  if (!row) throw new ApiError("NOT_FOUND", "찾지 못했어요.");
  if (row.authorMemberId !== viewer.memberId) throw new ApiError("FORBIDDEN", "내가 붙인 것만 뗄 수 있어요.");
  await prisma.treeDecoration.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
  return { body: successBody({ ok: true }, requestId) };
});
