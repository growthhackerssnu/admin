import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { isRevealed, letterInput, parseOr400, treeOwner, treeViewer } from "@/hr/lib/trees";
import { prisma } from "@/lib/prisma";

// POST /api/v1/trees/:ownerPageId/letters { wrap, paper, body, x, y } — 편지를 단다(19기·마스터, 공개 전까지).
export const POST = withApiHandler<{ ownerPageId: string }>(async (req, { member, params, requestId }) => {
  const viewer = await treeViewer(member);
  const owner = await treeOwner(params.ownerPageId);
  if (isRevealed()) throw new ApiError("FORBIDDEN", "1월 16일에 편지가 열려서 더는 달 수 없어요.");
  const input = parseOr400(letterInput, await req.json().catch(() => null));
  const letter = await prisma.treeLetter.create({
    data: { ownerPageId: owner.notionPageId, authorMemberId: viewer.memberId, wrap: input.wrap, paper: input.paper, body: input.body, signature: input.signature || null, posX: input.x, posY: input.y },
  });
  return { status: 201, body: successBody({ id: letter.id }, requestId) };
});
