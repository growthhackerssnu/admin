import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { canOpenToday, isRevealed, isTreeOwner, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

type P = { ownerPageId: string; letterId: string };

// POST /api/v1/trees/:ownerPageId/letters/:letterId/open — 받는 사람이 공개 전에 편지 한 통을 연다(하루에 한 통, KST).
// 연 편지는 그 뒤로 언제든 다시 읽는다. 쓴 사람 이름은 공개(19기 트리 1월 16일, 20기 트리 1월 8일 18시) 때 보인다.
export const POST = withApiHandler<P>(async (_req, { member, params, requestId }) => {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  if (!isTreeOwner(owner.notionPageId, viewer)) throw new ApiError("FORBIDDEN", "받는 사람만 편지를 열 수 있어요.");
  if (isRevealed(owner.revealAt)) return { body: successBody({ ok: true }, requestId) };
  await prisma.$transaction(
    async (tx) => {
      const letters = await tx.treeLetter.findMany({
        where: { ownerPageId: owner.notionPageId, deletedAt: null },
        select: { id: true, openedAt: true },
      });
      const letter = letters.find((l) => l.id === params.letterId);
      if (!letter) throw new ApiError("NOT_FOUND", "편지를 찾지 못했어요.");
      if (letter.openedAt) return;
      if (!canOpenToday(letters.map((l) => l.openedAt), owner.revealAt)) throw new ApiError("FORBIDDEN", "오늘은 이미 한 통을 열었어요. 내일 또 열 수 있어요.");
      await tx.treeLetter.update({ where: { id: letter.id }, data: { openedAt: new Date() } });
    },
    { isolationLevel: "Serializable" },
  );
  return { body: successBody({ ok: true }, requestId) };
});
