import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { decorationInput, parseOr400, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

// POST /api/v1/trees/:ownerPageId/decorations { kind: emoji|classic, key, x, y } — 편지 없이 스티커를 붙인다.
export const POST = withApiHandler<{ ownerPageId: string }>(async (req, { member, params, requestId }) => {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  const input = parseOr400(decorationInput, await req.json().catch(() => null));
  const row = await prisma.treeDecoration.create({
    data: { ownerPageId: owner.notionPageId, authorMemberId: viewer.memberId, kind: input.kind, key: input.key, posX: input.x, posY: input.y },
  });
  return { status: 201, body: successBody({ id: row.id }, requestId) };
});
