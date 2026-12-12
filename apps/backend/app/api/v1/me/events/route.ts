import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { eventTime, memberEventsSchema } from "@/portal/lib/memberEvents";
import { prisma } from "@/lib/prisma";

// POST /api/v1/me/events — 내 활동 기록(페이지 조회·저장 요청)을 모아서 쌓는다(lib/activity.ts가 보낸다).
// "다른 권한으로 보기" 중에는 쌓지 않는다 — 그 회원이 한 일이 아니다.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const viewAs = req.headers.get("x-view-as");
  // master 계정이 한 일은 기록하지 않는다.
  if (member.master || (viewAs && viewAs !== "off")) return { body: successBody({ saved: 0 }, requestId) };

  const parsed = memberEventsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "활동 기록 형식이 맞지 않습니다.");

  const now = new Date();
  const { count } = await prisma.memberEvent.createMany({
    data: parsed.data.events.map((e) => ({
      memberId: member.id,
      type: e.type,
      path: e.path,
      label: e.label ?? null,
      at: eventTime(e.at, now),
    })),
  });
  return { body: successBody({ saved: count }, requestId) };
});
