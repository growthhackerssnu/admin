import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { canOpenToday, canRead, canSeeAuthor, isRevealed, isTreeOwner, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

// GET /api/v1/trees/:ownerPageId — 19·20기 트리 하나: 달린 편지(편지봉투·선물상자)와 스티커.
// 편지 내용은 읽을 수 있는 사람에게만, 쓴 사람 이름은 볼 수 있는 사람에게만 담는다(lib/trees.ts canRead·canSeeAuthor).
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
  const now = new Date();
  const owns = isTreeOwner(owner.notionPageId, viewer);
  return {
    body: successBody(
      {
        owner: { notionPageId: owner.notionPageId, name: owner.name, cohort: owner.cohort },
        revealAt: owner.revealAt.toISOString(),
        revealed: isRevealed(owner.revealAt, now),
        // 받는 사람만: 오늘 한 통을 더 열 수 있는지(공개 전, 하루에 한 통).
        ...(owns && { canOpenToday: canOpenToday(letters.map((l) => l.openedAt), owner.revealAt, now) }),
        letters: letters.map((l) => {
          const readable = canRead(l, viewer, owner.revealAt, now);
          return {
            id: l.id,
            wrap: l.wrap,
            x: l.posX,
            y: l.posY,
            mine: l.authorMemberId === viewer.memberId,
            readable,
            ...(owns && { opened: l.openedAt !== null }),
            ...(readable ? { paper: l.paper, body: l.body, signature: l.signature ?? "", createdAt: l.createdAt.toISOString() } : {}),
            ...(readable && canSeeAuthor(l, viewer, owner.revealAt, now) ? { author: authorName(l.author) } : {}),
          };
        }),
        decorations: decorations.map((d) => ({ id: d.id, kind: d.kind, key: d.key, x: d.posX, y: d.posY, mine: d.authorMemberId === member.id })),
      },
      requestId,
    ),
  };
});
