import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { engagementInclude, engagementStage, formatDate, memberNames, stageInputOf, todayKst, visibleEngagementWhere } from "@/dh/lib/crm/engagement";
import { parseSeason, salesColumn, salesColumns, seasonLabel, type SalesColumn } from "@/dh/lib/crm/notionPipelineMap";
import {
  currentSeason,
  daysSince,
  kickoffOf,
  lastMeeting,
  lostReasonLabels,
  nextMeeting,
  primaryAction,
  queueSection,
  queueSections,
  salesSettingsOf,
  seasonChoices,
  seasonTarget,
  shiftSeason,
  staleDays,
  suggestNext,
  weekRange,
  weeksUntil,
  wonCompanies,
  type DealFacts,
  type LostReason,
} from "@/dh/lib/crm/sales";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

const salesInclude = {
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
type SalesRow = Prisma.EngagementGetPayload<{ include: typeof salesInclude }>;

const quarterWhere = (label: string) => ({ targetQuarter: parseSeason(label)! });

const sortKey = (section: string, d: { nextActionDueDate: string | null; nextMeetingAt: string | null; lastMeetingAt: string | null; lastTouchAt: string }) =>
  (section === "today" ? d.nextActionDueDate : section === "prep" ? d.nextMeetingAt : section === "after" ? d.lastMeetingAt : d.lastTouchAt) ?? "";

function facts(row: SalesRow, now: Date): DealFacts {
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

// GET /engagements/sales?season=27-1Q — 수주 관리(오늘 할 일·시즌 파이프라인)를 한 번에 준다.
// 시즌을 안 주면 지금 수주 중인 시즌(킥오프가 아직 안 온 가장 이른 시즌). 규칙은 src/dh/lib/crm/sales.ts.
// ponytail: 한 시즌 컨택은 수백 건 이하라 전부 읽어 메모리에서 나눈다. 수천 건이 되면 칸별로 나눠 읽는다.
export const GET = withListupApiHandler(async (req, { member }) => {
  requireExternalReader(member);
  const now = new Date();
  const today = formatDate(todayKst(now))!;
  const settings = salesSettingsOf(await prisma.salesSetting.findUnique({ where: { id: "default" } }));
  const current = currentSeason(today, settings);
  const asked = new URL(req.url).searchParams.get("season") ?? "";
  const season = parseSeason(asked) ? asked : current;
  const prev = shiftSeason(season, -1);
  const week = weekRange(now);

  const [quarters, projectSeasons, rows, prevRows, projects, weekMeetings] = await Promise.all([
    prisma.targetQuarter.findMany({ where: { engagements: { some: visibleEngagementWhere } }, select: { id: true, year: true, quarter: true } }),
    // 프로젝트(백서)가 있는 시즌도 고를 수 있게 한다(재수주 후보를 보려고).
    prisma.pastProject.findMany({
      where: { year: { not: null }, quarter: { not: null } },
      distinct: ["year", "quarter"],
      select: { year: true, quarter: true },
    }),
    prisma.engagement.findMany({ where: { ...visibleEngagementWhere, ...quarterWhere(season) }, include: salesInclude, orderBy: [{ startedAt: "desc" }, { id: "desc" }] }),
    prisma.engagement.findMany({ where: { ...visibleEngagementWhere, ...quarterWhere(prev) }, include: engagementInclude }),
    prisma.pastProject.findMany({
      where: { OR: [parseSeason(season)!, parseSeason(prev)!].map((s) => ({ year: s.year, quarter: s.quarter })) },
      select: { companyId: true, year: true, quarter: true, company: { select: { name: true } } },
    }),
    prisma.engagementActivity.findMany({
      where: { type: "meeting", occurredAt: { gte: week.from, lt: week.to }, engagement: visibleEngagementWhere },
      select: {
        id: true,
        occurredAt: true,
        ourAttendeeIds: true,
        engagement: { select: { id: true, companyId: true, ownerId: true, company: { select: { name: true } }, researcher: { select: { displayName: true } } } },
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const companyIds = [...new Set(rows.map((r) => r.companyId))];
  const pastCounts = await prisma.pastProject.groupBy({ by: ["companyId"], where: { companyId: { in: companyIds } }, _count: true });
  const hasPast = new Set(pastCounts.map((p) => p.companyId));
  const names = await memberNames(prisma, [
    ...rows.map((r) => r.ownerId),
    ...weekMeetings.flatMap((m) => [m.engagement.ownerId, ...m.ourAttendeeIds]),
  ]);

  const inSeason = (p: { year: number | null; quarter: number | null }, label: string) =>
    p.year !== null && p.quarter !== null && seasonLabel(p.year, p.quarter) === label;
  const seasonProjects = projects.filter((p) => inSeason(p, season));
  const projectCompanies = new Set(seasonProjects.map((p) => p.companyId));

  const deals = rows.map((row) => {
    const f = facts(row, now);
    const section = queueSection(f, now, today, settings);
    const upcoming = nextMeeting(f, now);
    const past = lastMeeting(f, now);
    return {
      id: row.id,
      company: row.company,
      source: row.source,
      stage: f.stage,
      column: f.column,
      priority: row.priority,
      owner: { id: row.ownerId, name: names.get(row.ownerId) ?? "담당자 미확인" },
      researcher: row.researcher ? { id: row.researcher.id, name: row.researcher.displayName } : null,
      counterpart: row.counterpartContact ? { name: row.counterpartContact.name, phone: row.counterpartContact.phone } : null,
      nextAction: row.nextAction,
      nextActionDueDate: f.nextActionDueDate,
      nextMeetingAt: upcoming?.toISOString() ?? null,
      lastMeetingAt: past?.toISOString() ?? null,
      lastTouchAt: f.lastTouchAt.toISOString(),
      daysInStage: daysSince(f.stageSince, now),
      daysSinceTouch: daysSince(f.lastTouchAt, now),
      latestStatus: row.latestStatus,
      lostReason: row.lostReason,
      recontactOn: formatDate(row.recontactOn),
      contractSignedAt: formatDate(row.contractSignedAt),
      projectCreated: projectCompanies.has(row.companyId),
      repeat: row.source === "repeat" || hasPast.has(row.companyId),
      section,
      primary: section ? primaryAction(section, f) : null,
      // 완료 창 기본값: 지금 할 일이 있으면 그걸 마친 다음 단계, 없으면(멈춘 곳) 지금 단계.
      suggestion: suggestNext(f, now, today, settings, { done: f.nextAction ? 1 : 0 }),
    };
  });

  // 목표·퍼널
  const won = wonCompanies(deals.map((d) => ({ companyId: d.company.id, stage: d.stage })), seasonProjects);
  const wonNames = [
    ...new Set([
      ...deals.filter((d) => d.column === "won").map((d) => d.company.name),
      ...seasonProjects.map((p) => p.company.name),
    ]),
  ];
  const count = (column: SalesColumn) => deals.filter((d) => d.column === column).length;
  const likely = new Set(deals.filter((d) => d.column === "meeting" || d.column === "after").map((d) => d.company.id).filter((id) => !won.has(id))).size;
  const kickoff = kickoffOf(season, settings)!;
  const ended = kickoff < today;
  const thisWeek = deals.filter((d) => d.nextMeetingAt && new Date(d.nextMeetingAt) < week.to).length;
  const sectionCount = (s: string) => deals.filter((d) => d.section === s).length;
  const silent = deals.filter((d) => d.column === "contacted" && d.daysSinceTouch > staleDays(settings)).length;
  const funnel = [
    { column: "contacted", label: "연락함·회신 대기", count: count("contacted"), hint: ended ? "시즌 종료" : `${staleDays(settings)}일 넘게 답 없음 ${silent}`, warn: !ended && silent > 0 },
    { column: "meeting", label: "미팅 예정", count: count("meeting"), hint: ended ? "시즌 종료" : `이번 주 ${thisWeek}`, warn: false },
    { column: "after", label: "미팅 후 회신 대기", count: count("after"), hint: ended ? "시즌 종료" : `후속 메일 안 감 ${sectionCount("after")}`, warn: !ended && sectionCount("after") > 0 },
    { column: "won", label: "확정", count: won.size, hint: wonNames.length ? wonNames.slice(0, 3).join("·") + (wonNames.length > 3 ? ` 외 ${wonNames.length - 3}` : "") : "아직 없음", warn: false },
  ];

  // 재수주 후보: 지난 시즌 확정 고객 중 이번 시즌 컨택이 없는 곳. 백서엔 재수주 O/X 의견 칸이 없어 의견은 싣지 않는다.
  const prevWon = new Map<string, string>();
  for (const e of prevRows) if (["won", "completed"].includes(engagementStage(stageInputOf(e)))) prevWon.set(e.companyId, e.company.name);
  for (const p of projects) if (inSeason(p, prev)) prevWon.set(p.companyId, p.company.name);
  const rehire = [...prevWon].filter(([id]) => !companyIds.includes(id)).map(([id, name]) => ({ company: { id, name }, last: prev }));

  const lostCounts = new Map<string, number>();
  for (const d of deals.filter((d) => d.column === "lost")) {
    const label = d.lostReason ? lostReasonLabels[d.lostReason as LostReason] : "사유 미기록";
    lostCounts.set(label, (lostCounts.get(label) ?? 0) + 1);
  }

  // 단계를 옮길 때 묻는 다음 할 일 기본값(카드 상태와 상관없는 값).
  const blank: DealFacts = { id: "", stage: "contacted", column: "contacted", nextAction: null, nextActionDueDate: null, researcherId: null, contractSigned: false, meetings: [], activities: [], stageSince: now, lastTouchAt: now };
  const moveDefaults = Object.fromEntries(salesColumns.map((column) => [column, suggestNext({ ...blank, column }, now, today, settings)]));

  return {
    body: successBody({
      today,
      me: { id: member.id },
      season,
      currentSeason: current,
      seasons: seasonChoices(
        [
          ...quarters.map((q) => seasonLabel(q.year, q.quarter)),
          ...projectSeasons.map((p) => seasonLabel(p.year!, p.quarter!)),
          season,
        ],
        current,
      ),
      quarterIds: Object.fromEntries(quarters.map((q) => [seasonLabel(q.year, q.quarter), q.id])),
      settings,
      goal: { target: seasonTarget(season, settings), won: won.size, likely, kickoff, weeksLeft: weeksUntil(today, kickoff), ended },
      funnel,
      // 칸 안 순서: 기한·미팅이 이른 것, 오래 멈춘 것부터.
      sections: queueSections.map((key) => ({
        key,
        ids: deals
          .filter((d) => d.section === key)
          .sort((a, b) => sortKey(key, a).localeCompare(sortKey(key, b)))
          .map((d) => d.id),
      })),
      deals,
      meetings: weekMeetings.map((m) => ({
        id: m.id,
        engagementId: m.engagement.id,
        company: { id: m.engagement.companyId, name: m.engagement.company.name },
        occurredAt: m.occurredAt.toISOString(),
        attendees: m.ourAttendeeIds.map((id) => names.get(id) ?? "알 수 없음"),
        owner: names.get(m.engagement.ownerId) ?? null,
        researcher: m.engagement.researcher?.displayName ?? null,
      })),
      rehire,
      lost: [...lostCounts].map(([reason, n]) => ({ reason, count: n })).sort((a, b) => b.count - a.count),
      moveDefaults,
    }),
  };
});
