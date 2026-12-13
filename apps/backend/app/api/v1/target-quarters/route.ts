import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead } from "@/dh/lib/humanReview/access";
import { ApiError, fieldErrorsOf } from "@/dh/lib/errors";
import { listBody, successBody } from "@/dh/lib/listup/errors";
import { withIdempotency } from "@/dh/lib/idempotency";
import { buildPage, parseCursor, parseLimit, takeWithLookahead } from "@/dh/lib/pagination";
import { prisma } from "@/lib/prisma";
import { serializeTargetQuarter } from "@/dh/lib/serializers/targetQuarter";
import { createTargetQuarterSchema } from "@/dh/lib/validation/targetQuarter";

// GET /target-quarters?limit=&cursor=  — 최근 분기부터(v0.4 §6.4)
export const GET = withListupApiHandler(async (req) => {
  const { searchParams } = new URL(req.url);
  const limit = parseLimit(searchParams);
  const cursor = parseCursor(searchParams);

  const rows = await prisma.targetQuarter.findMany({
    take: takeWithLookahead(limit),
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: [{ year: "desc" }, { quarter: "desc" }],
  });

  const { items, nextCursor, hasMore } = buildPage(rows, limit);
  return { body: listBody(items.map(serializeTargetQuarter), { nextCursor, hasMore }) };
});

// POST /target-quarters — 분기 추가. 탐색이나 Cycle을 자동 생성하지 않는다.
// 분기는 팀 공용 라벨이라 팀장·관리자만 만든다(화면 버튼과 같은 규칙).
export const POST = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const body = await req.json().catch(() => null);
  const parsed = createTargetQuarterSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError("VALIDATION_ERROR", "입력값을 확인하세요.", {
      fieldErrors: fieldErrorsOf(parsed.error.flatten().fieldErrors),
    });
  }
  const { year, quarter } = parsed.data;

  return withIdempotency(req, member, "POST /target-quarters", parsed.data, async (tx) => {
    const existing = await tx.targetQuarter.findUnique({
      where: { year_quarter: { year, quarter } },
    });
    if (existing) {
      // 이미 있으면 기존 ID를 알려주고 화면이 그걸 쓰게 한다(v0.4 §6.4).
      throw new ApiError("ALREADY_EXISTS", "이미 있는 목표 분기입니다.", {
        fieldErrors: { existingId: existing.id },
      });
    }

    const created = await tx.targetQuarter.create({ data: { year, quarter } });
    return { status: 201, body: successBody(serializeTargetQuarter(created)) };
  });
});
