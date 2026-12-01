// 수주 관리 한 줄(컨택)을 읽고 사실(DealFacts)로 바꾼다. 수주 관리 화면(GET /engagements/sales)과
// 사이드바 알림(portal/lib/notifications.ts)이 같은 규칙으로 '기한 지남 · 오늘' 칸을 세도록 한곳에 둔다.
import { engagementInclude, engagementStage, formatDate, stageInputOf, todayKst, visibleEngagementWhere } from "./engagement";
import { parseSeason, salesColumn } from "./notionPipelineMap";
import { currentSeason, queueSection, salesSettingsOf, type DealFacts } from "./sales";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

export const salesInclude = {
  ...engagementInclude,
  outreach: {
    select: {
      outcomeStatus: true,
      outcomeEvents: { select: { recordedAt: true }, orderBy: { recordedAt: "desc" }, take: 1 },
      sentMessages: { select: { sentAt: true }, orderBy: { sentAt: "desc" }, take: 1 },
    },
  },
  counterpartContact: { select: { id: true, name: true, title: true, phone: true } },
  activities: { where: { type: { not: "stage_change" } }, select: { type: true, occurredAt: true } },
} satisfies Prisma.EngagementInclude;
export type SalesRow = Prisma.EngagementGetPayload<{ include: typeof salesInclude }>;

export const quarterWhere = (label: string) => ({ targetQuarter: parseSeason(label)! });

export function facts(row: SalesRow, now: Date): DealFacts {
  const input = stageInputOf(row);
  const stage = engagementStage(input);
  const meetings = row.activities.filter((a) => a.type === "meeting").map((a) => a.occurredAt);
  const activities = row.activities.filter((a) => a.type !== "meeting");
  const stageSince = row.stage === stage && row.stageSetAt ? row.stageSetAt : (input.outreach?.lastOutcomeAt ?? row.startedAt);
  const touches = [row.startedAt, row.stageSetAt, row.outreach?.sentMessages[0]?.sentAt, ...row.activities.map((a) => a.occurredAt)]
    .filter((d): d is Date => Boolean(d) && d! <= now);
  return {
    id: row.id,
    stage,
    column: salesColumn(stage, meetings.some((m) => m > now)),
    nextAction: row.nextAction,
    nextActionDueDate: formatDate(row.nextActionDueDate),
    researcherId: row.researcherId,
    contractSigned: Boolean(row.contractSignedAt),
    meetings,
    activities,
    stageSince,
    lastTouchAt: new Date(Math.max(...touches.map(Number))),
  };
}


// 지금 시즌의 '기한 지남 · 오늘'(다음 할 일 날짜가 오늘이거나 지남) 컨택 수. ownerId를 주면 그 사람 담당만.
// 수주 관리 탭 숫자와 사이드바 배지가 이 숫자 하나다.
export async function dueTodayCount(ownerId?: string, now = new Date()) {
  const today = formatDate(todayKst(now))!;
  const settings = salesSettingsOf(await prisma.salesSetting.findUnique({ where: { id: "default" } }));
  const season = currentSeason(today, settings);
  const rows = await prisma.engagement.findMany({
    where: { ...visibleEngagementWhere, ...quarterWhere(season), ...(ownerId ? { ownerId } : {}) },
    include: salesInclude,
  });
  return rows.filter((row) => queueSection(facts(row, now), now, today, settings) === "today").length;
}
