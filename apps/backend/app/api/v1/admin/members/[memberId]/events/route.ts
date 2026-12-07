import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { prisma } from "@/lib/prisma";

const PAGE = 200;

// GET /api/v1/admin/members/:memberId/events?before=<ISO> — 그 회원의 활동 기록, 최신순. 마스터만.
export const GET = withApiHandler<{ memberId: string }>(async (req, { member, requestId, params }) => {
  if (!member.master) throw new ApiError("FORBIDDEN", "마스터 계정만 볼 수 있습니다.");

  const before = new URL(req.url).searchParams.get("before");
  const beforeAt = before ? new Date(before) : null;
  if (beforeAt && Number.isNaN(beforeAt.getTime())) throw new ApiError("VALIDATION_ERROR", "before 형식이 맞지 않습니다.");

  const rows = await prisma.memberEvent.findMany({
    where: { memberId: params.memberId, ...(beforeAt ? { at: { lt: beforeAt } } : {}) },
    orderBy: { at: "desc" },
    take: PAGE + 1,
    select: { id: true, type: true, path: true, label: true, at: true },
  });
  const page = rows.slice(0, PAGE);
  return {
    body: successBody(
      {
        items: page.map((e) => ({ ...e, at: e.at.toISOString() })),
        nextBefore: rows.length > PAGE ? page[page.length - 1]!.at.toISOString() : null,
      },
      requestId,
    ),
  };
});
