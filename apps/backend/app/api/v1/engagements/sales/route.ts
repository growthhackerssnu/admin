import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { engagementStage, formatDate, memberNames, ownerIdsOf, stageInputOf, todayKst, visibleEngagementWhere } from "@/dh/lib/crm/engagement";
import { parseSeason, salesColumns, seasonLabel, type SalesColumn } from "@/dh/lib/crm/notionPipelineMap";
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
import { memberPhotos } from "@/hr/lib/memberPhotos";
import { prisma } from "@/lib/prisma";
import { awaitingFirstReply, facts, quarterWhere, salesInclude } from "@/dh/lib/crm/salesRows";
import { recontactList } from "@/dh/lib/crm/recontactList";
import { engagementInclude as baseInclude } from "@/dh/lib/crm/engagement";
import { companyLogoSelect, logoDomain } from "@/dh/lib/companyLogo";

const sortKey = (section: string, d: { nextActionDueDate: string | null; nextMeetingAt: string | null; lastMeetingAt: string | null; lastTouchAt: string }) =>
  (section === "today" ? d.nextActionDueDate : section === "prep" ? d.nextMeetingAt : section === "after" ? d.lastMeetingAt : d.lastTouchAt) ?? "";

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

  const [quarters, projectSeasons, rows, projects, weekMeetings] = await Promise.all([
    prisma.targetQuarter.findMany({ where: { engagements: { some: visibleEngagementWhere } }, select: { id: true, year: true, quarter: true } }),
    // 프로젝트(백서)가 있는 시즌도 고를 수 있게 한다(재수주 후보를 보려고).
    prisma.pastProject.findMany({
      where: { year: { not: null }, quarter: { not: null } },
      distinct: ["year", "quarter"],
      select: { year: true, quarter: true },
    }),
    prisma.engagement.findMany({ where: { ...visibleEngagementWhere, ...quarterWhere(season) }, include: salesInclude, orderBy: [{ startedAt: "desc" }, { id: "desc" }] }),
    prisma.pastProject.findMany({
      // 무산된 프로젝트도 읽어서 아래에서 가른다(무산만 있는 기업은 컨택이 확정이어도 확정 기업으로 세지 않는다).
      where: { OR: [parseSeason(season)!, parseSeason(prev)!].map((s) => ({ year: s.year, quarter: s.quarter })) },
      select: { companyId: true, year: true, quarter: true, status: true, company: { select: { name: true } } },
    }),
    prisma.engagementActivity.findMany({
      where: { type: "meeting", occurredAt: { gte: week.from, lt: week.to }, engagement: visibleEngagementWhere },
      select: {
        id: true,
        occurredAt: true,
        ourAttendeeIds: true,
        engagement: { select: { id: true, companyId: true, ownerId: true, company: { select: { name: true, ...companyLogoSelect } }, researcher: { select: { id: true, displayName: true } } } },
      },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const companyIds = [...new Set(rows.map((r) => r.companyId))];
  const pastCounts = await prisma.pastProject.groupBy({ by: ["companyId"], where: { companyId: { in: companyIds } }, _count: true });
  const hasPast = new Set(pastCounts.map((p) => p.companyId));
  const memberIds = [...rows.flatMap(ownerIdsOf), ...weekMeetings.flatMap((m) => [m.engagement.ownerId, ...m.ourAttendeeIds])];
  const [names, photos] = await Promise.all([
    memberNames(prisma, memberIds),
    memberPhotos([...memberIds, ...weekMeetings.map((m) => m.engagement.researcher?.id)]),
  ]);

  const inSeason = (p: { year: number | null; quarter: number | null }, label: string) =>
    p.year !== null && p.quarter !== null && seasonLabel(p.year, p.quarter) === label;
  const thisSeason = projects.filter((p) => inSeason(p, season));
  const seasonProjects = thisSeason.filter((p) => p.status !== "cancelled");
  const projectCompanies = new Set(seasonProjects.map((p) => p.companyId));
  // 이 시즌 프로젝트가 모두 무산된 기업: 컨택 단계가 확정이어도 목표의 확정 기업에서 뺀다(PWC 26-4Q).
  const cancelledOnly = new Set(
    thisSeason.filter((p) => p.status === "cancelled" && !projectCompanies.has(p.companyId)).map((p) => p.companyId),
  );

  const deals = rows.flatMap((row) => {
    const f = facts(row, now);
    const repeat = row.source === "repeat" || hasPast.has(row.companyId);
    if (awaitingFirstReply(row, f.column, repeat)) return [];
    const section = queueSection(f, now, today, settings);
    const upcoming = nextMeeting(f, now);
    const past = lastMeeting(f, now);
    return [{
      id: row.id,
      company: { id: row.company.id, name: row.company.name, domain: logoDomain(row.company) },
      source: row.source,
      stage: f.stage,
      column: f.column,
      priority: row.priority,
      owner: { id: row.ownerId, name: names.get(row.ownerId) ?? "담당자 미확인" },
      owners: ownerIdsOf(row).map((id) => ({ id, name: names.get(id) ?? "담당자 미확인" })),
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
      repeat,
      section,
      primary: section ? primaryAction(section, f) : null,
      // 완료 창 기본값: 지금 할 일이 있으면 그걸 마친 다음 단계, 없으면(멈춘 곳) 지금 단계.
      suggestion: suggestNext(f, now, today, settings, { done: f.nextAction ? 1 : 0 }),
    }];
  });

  // 목표·퍼널
  const counted = deals.filter((d) => !cancelledOnly.has(d.company.id));
  const won = wonCompanies(counted.map((d) => ({ companyId: d.company.id, stage: d.stage })), seasonProjects);
  const wonNames = [
    ...new Set([
      ...counted.filter((d) => d.column === "won").map((d) => d.company.name),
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
    { column: "replied", label: "회신 받음", count: count("replied"), hint: ended ? "시즌 종료" : "미팅 일정 잡기", warn: false },
    { column: "meeting", label: "미팅 예정", count: count("meeting"), hint: ended ? "시즌 종료" : `이번 주 ${thisWeek}`, warn: false },
    { column: "after", label: "미팅 후 회신 대기", count: count("after"), hint: ended ? "시즌 종료" : `후속 메일 안 감 ${sectionCount("after")}`, warn: !ended && sectionCount("after") > 0 },
    { column: "won", label: "확정", count: won.size, hint: wonNames.length ? wonNames.slice(0, 3).join("·") + (wonNames.length > 3 ? ` 외 ${wonNames.length - 3}` : "") : "아직 없음", warn: false },
  ];

  // 재컨택할 곳(대협 수주 시도 ② 과거 기업 재컨택): 프로젝트·미팅·답장이 있었던 지난 기업 중 이번 시즌 컨택이 없는 곳.
  // ponytail: 지난 컨택은 수백 건이라 전부 읽어 메모리에서 고른다. 수천 건이 되면 유의미한 것만 SQL로 거른다.
  const [pastRows, allProjects] = await Promise.all([
    prisma.engagement.findMany({
      where: { ...visibleEngagementWhere, NOT: quarterWhere(season) },
      include: {
        ...baseInclude,
        counterpartContact: { select: { id: true, name: true, title: true, endpoints: { where: { channel: "email" }, select: { address: true }, take: 1 } } },
        activities: { where: { type: "meeting" }, select: { id: true }, take: 1 },
      },
    }),
    prisma.pastProject.findMany({ select: { companyId: true, year: true, quarter: true, contactId: true, company: { select: { name: true } } } }),
  ]);
  const rehire = recontactList(
    pastRows.map((e) => ({
      companyId: e.companyId,
      companyName: e.company.name,
      season: e.targetQuarter ? seasonLabel(e.targetQuarter.year, e.targetQuarter.quarter) : null,
      at: e.startedAt,
      stage: engagementStage(stageInputOf(e)),
      hadMeeting: e.activities.length > 0,
      replied: !!e.outreach?.outcomeStatus && e.outreach.outcomeStatus !== "pending",
      recontactOn: e.recontactOn,
      counterpart: e.counterpartContact
        ? { contactId: e.counterpartContact.id, name: e.counterpartContact.name, email: e.counterpartContact.endpoints[0]?.address ?? null }
        : null,
    })),
    allProjects.map((p) => ({
      companyId: p.companyId,
      companyName: p.company.name,
      season: p.year !== null && p.quarter !== null ? seasonLabel(p.year, p.quarter) : null,
      contactId: p.contactId,
    })),
    { contactedNow: new Set(companyIds), today: now },
  );
  // 목록에 기업 로고(도메인 파비콘)를 붙인다.
  const domains = new Map(
    (await prisma.company.findMany({ where: { id: { in: rehire.map((r) => r.company.id) } }, select: { id: true, ...companyLogoSelect } }))
      .map((c) => [c.id, logoDomain(c)]),
  );
  for (const r of rehire) r.company.domain = domains.get(r.company.id) ?? null;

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
        company: { id: m.engagement.companyId, name: m.engagement.company.name, domain: logoDomain(m.engagement.company) },
        occurredAt: m.occurredAt.toISOString(),
        attendees: m.ourAttendeeIds.map((id) => names.get(id) ?? "알 수 없음"),
        owner: names.get(m.engagement.ownerId) ?? null,
        researcher: m.engagement.researcher?.displayName ?? null,
        // 이름 옆 사진용: 참석자(없으면 담당자)와 사전조사 담당자의 회원 id.
        personId: m.ourAttendeeIds[0] ?? m.engagement.ownerId,
        researcherId: m.engagement.researcher?.id ?? null,
      })),
      photos,
      rehire,
      lost: [...lostCounts].map(([reason, n]) => ({ reason, count: n })).sort((a, b) => b.count - a.count),
      moveDefaults,
    }),
  };
});
