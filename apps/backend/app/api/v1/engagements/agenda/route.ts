import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  engagementInclude,
  engagementStage,
  memberNames,
  ownerIdsOf,
  serializeEngagement,
  stageInputOf,
  todayKst,
  visibleEngagementWhere,
} from "@/dh/lib/crm/engagement";
import { prisma } from "@/lib/prisma";

const DAY = 86_400_000;

// GET /engagements/agenda — 기업 관리 상단: 앞으로 2주 안의 미팅과 기한이 지난 다음 할 일.
// 끝난 컨택(프로젝트 완료·보류·거절)의 할 일은 기한이 지나도 빼고, 기한이 오늘인 할 일은 아직 지나지 않은 것으로 본다.
export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  const now = new Date();
  const [meetings, overdue] = await Promise.all([
    prisma.engagementActivity.findMany({
      where: {
        type: "meeting",
        occurredAt: { gte: new Date(now.getTime() - 3600_000), lt: new Date(now.getTime() + 14 * DAY) },
        engagement: visibleEngagementWhere,
      },
      include: { engagement: { select: { id: true, company: { select: { id: true, name: true } } } } },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: 50,
    }),
    prisma.engagement.findMany({
      where: { nextAction: { not: null }, nextActionDueDate: { lt: todayKst(now) }, ...visibleEngagementWhere },
      include: engagementInclude,
      orderBy: [{ nextActionDueDate: "asc" }, { id: "asc" }],
      take: 100,
    }),
  ]);
  const open = overdue.filter((e) => !["completed", "closed"].includes(engagementStage(stageInputOf(e))));
  const names = await memberNames(prisma, [...open.flatMap(ownerIdsOf), ...meetings.flatMap((m) => m.ourAttendeeIds)]);
  return {
    body: successBody({
      upcomingMeetings: meetings.map((m) => ({
        id: m.id,
        engagementId: m.engagementId,
        company: m.engagement.company,
        occurredAt: m.occurredAt.toISOString(),
        location: m.location,
        body: m.body,
        ourAttendees: m.ourAttendeeIds.map((id) => ({ id, name: names.get(id) ?? "알 수 없음" })),
      })),
      overdueActions: open.map((e) => serializeEngagement(e, names)),
    }),
  };
});
