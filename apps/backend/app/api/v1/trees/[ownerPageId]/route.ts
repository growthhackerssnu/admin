import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { canRead, isRevealed, TREE_REVEAL_AT, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

// GET /api/v1/trees/:ownerPageId — 19기 트리 하나: 달린 편지(편지봉투·선물상자)와 스티커.
// 편지 내용·쓴 사람은 읽을 수 있는 사람(공개 뒤, 받는 사람, 쓴 사람)에게만 담는다(lib/trees.ts).
export const GET = withApiHandler<{ ownerPageId: string }>(async (_req, { member, params, requestId }) => {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  const [letters, decorations] = await Promise.all([
    prisma.treeLetter.findMany({
      where: { ownerPageId: owner.notionPageId, deletedAt: null },
      orderBy: { createdAt: "asc" },
      include: { author: { select: { master: true, claimedPersonEntry: { select: { name: true } } } } },
    }),
    prisma.treeDecoration.findMany({ where: { ownerPageId: owner.notionPageId, deletedAt: null }, orderBy: { createdAt: "asc" } }),
  ]);
  const authorName = (a: { master: boolean; claimedPersonEntry: { name: string } | null }) =>
    a.claimedPersonEntry?.name ?? (a.master ? "Master" : "익명");
  return {
    body: successBody(
      {
        owner: { notionPageId: owner.notionPageId, name: owner.name },
        revealAt: TREE_REVEAL_AT.toISOString(),
        revealed: isRevealed(),
        letters: letters.map((l) => {
          const readable = canRead(l, viewer);
          return {
            id: l.id,
            wrap: l.wrap,
            x: l.posX,
            y: l.posY,
            mine: l.authorMemberId === viewer.memberId,
            readable,
            ...(readable ? { paper: l.paper, body: l.body, author: authorName(l.author), createdAt: l.createdAt.toISOString() } : {}),
          };
        }),
        decorations: decorations.map((d) => ({ id: d.id, kind: d.kind, key: d.key, x: d.posX, y: d.posY, mine: d.authorMemberId === member.id })),
      },
      requestId,
    ),
  };
});
