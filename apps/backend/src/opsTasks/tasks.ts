import type { OpsRole, OpsTask, OpsTaskKind, OpsTaskStatus, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "@/portal/lib/errors";
import { ALL_TEAMS_TAG, ASSIGN_GROUPS, groupsOf, TEAM_ROLES, canUseHome, HOME_TEAMS, type HomeTeam, addDays, carryOver, inSeason, kstDate, kstMidnight } from "./rules";

// 팀 홈. 내 할 일·앞으로 2주는 담당자인 것만(운영진 회의는 모두), 타임라인·회의록은 팀 전체(노션 팀 페이지처럼).

const UPCOMING_DAYS = 14;

const visibleTo = (memberId: string): Prisma.OpsTaskWhereInput => ({
  OR: [{ assigneeIds: { has: memberId } }, { kind: "meeting", teams: { has: ALL_TEAMS_TAG } }],
});

const ofTeam = (team: HomeTeam): Prisma.OpsTaskWhereInput => ({
  OR: [{ teams: { hasSome: [...HOME_TEAMS[team]] } }, { kind: "meeting", teams: { has: ALL_TEAMS_TAG } }],
});

export function serialize(t: OpsTask, names: Map<string, string>) {
  const day = (at: Date | null) => (at ? (t.allDay ? kstDate(at) : at.toISOString()) : null);
  return {
    id: t.id,
    title: t.title,
    kind: t.kind,
    status: t.status,
    teams: t.teams,
    category: t.category,
    allDay: t.allDay,
    startsAt: day(t.startsAt),
    endsAt: day(t.endsAt),
    assignees: [...t.assigneeIds.map((id) => ({ id, name: names.get(id) ?? "알 수 없음" })), ...t.otherAssignees.map((name) => ({ id: null, name }))],
  };
}

async function memberNames() {
  const rows = await prisma.member.findMany({
    where: { active: true },
    select: { id: true, displayName: true, role: true, opsRoles: { select: { opsRole: true } }, claimedPersonEntry: { select: { cohort: true } } },
    orderBy: { displayName: "asc" },
  });
  return rows;
}

/** 담당자: 관리자 계정(공용)은 안 된다. 비어 있으면 만든 사람(관리자면 고르라고 한다). */
async function checkAssignees(member: MemberWithOpsRoles, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) {
    if (member.role === "admin") throw new ApiError("VALIDATION_ERROR", "담당자를 골라 주세요. 관리자 계정은 담당자가 될 수 없어요.");
    return [member.id];
  }
  const admins = await prisma.member.count({ where: { id: { in: unique }, role: "admin" } });
  if (admins) throw new ApiError("VALIDATION_ERROR", "관리자 계정은 담당자로 지정할 수 없어요.");
  return unique;
}

/** 팀원 명단(노션 팀 페이지 MEMBERS처럼): 기수 순, 기수 안에선 팀장 먼저, 그다음 이름 순. 사진은 그핵드인 프로필. */
async function teamMembers(team: HomeTeam) {
  const roles = TEAM_ROLES[team];
  const order = new Map(roles.map(([role], i) => [role, i]));
  const rows = await prisma.memberOpsRole.findMany({
    where: { opsRole: { in: roles.map(([r]) => r) as OpsRole[] }, member: { active: true } },
    select: { opsRole: true, member: { select: { id: true, displayName: true, claimedPersonEntry: { select: { notionPageId: true } } } } },
  });
  const pageIds = rows.flatMap((r) => (r.member.claimedPersonEntry ? [r.member.claimedPersonEntry.notionPageId] : []));
  // 노션 페이지 ID는 표마다 대시 유무가 다를 수 있어 대시를 뺀 값으로 맞춘다.
  const key = (id: string) => id.replace(/-/g, "");
  const profiles = new Map(
    (
      await prisma.profile.findMany({
        where: { notionPageId: { in: [...pageIds, ...pageIds.map(key)] } },
        select: { notionPageId: true, cohort: true, profileImageUrl: true },
      })
    ).map((p) => [key(p.notionPageId), p]),
  );
  const byMember = new Map<string, { id: string; name: string; title: string | null; rank: number; profileId: string | null; cohort: number | null; photo: string | null }>();
  // HR 홈 팀원은 HR 직책이 있는 사람만(에듀팀만 하는 사람은 뺀다).
  const hrIds = new Set(rows.filter((r) => r.opsRole.startsWith("hr_")).map((r) => r.member.id));
  for (const r of rows) {
    if (team === "HR" && !hrIds.has(r.member.id)) continue;
    const rank = order.get(r.opsRole)!;
    const prev = byMember.get(r.member.id);
    if (prev && prev.rank <= rank) continue; // 한 사람이 여러 직책이면 위 직책 하나만
    const pageId = r.member.claimedPersonEntry?.notionPageId ?? null;
    const prof = pageId ? profiles.get(key(pageId)) : undefined;
    byMember.set(r.member.id, {
      id: r.member.id,
      name: r.member.displayName,
      title: roles[rank]![1],
      rank,
      profileId: pageId,
      cohort: prof?.cohort ?? null,
      photo: prof?.profileImageUrl ?? null,
    });
  }
  // 기수 순(19기 먼저), 같은 기수 안에선 팀장·임원(직책 순, "에듀" 같은 소속 표시는 팀원과 같다) 먼저, 그다음 이름 순.
  const isHead = (m: { title: string | null }) => !!m.title && m.title !== "에듀";
  return [...byMember.values()]
    .sort((a, b) => (a.cohort ?? 99) - (b.cohort ?? 99) || Number(isHead(b)) - Number(isHead(a)) || (isHead(a) ? a.rank - b.rank : 0) || a.name.localeCompare(b.name, "ko"))
    .map(({ rank: _rank, ...m }) => m);
}

/** 지금 운영 기수: 최근 반년 동안 날짜가 있는 할 일이 가장 많은 기수. */
async function currentCohort(now: Date) {
  const rows = await prisma.opsTask.groupBy({
    by: ["cohort"],
    where: { cohort: { not: null }, startsAt: { gte: new Date(+now - 180 * 86_400_000), lte: now } },
    _count: true,
  });
  return rows.sort((a, b) => b._count - a._count)[0]?.cohort ?? null;
}

const notionUrl = (id: string | null) => (id ? `https://www.notion.so/${id.replace(/-/g, "")}` : null);

/**
 * 팀 홈 한 화면(노션 팀 페이지를 본떴다):
 * 내 할 일(담당자인 것만) · 앞으로 2주(내 일정 + 운영진 회의) · 팀원 · 회의록 · 이번 기수 타임라인(팀 전체) ·
 * 지난 기수 이맘때 · 자료.
 */
export async function teamHome(member: MemberWithOpsRoles, team: HomeTeam, now = new Date()) {
  assertHome(member, team);
  const today = kstDate(now);
  const from = kstMidnight(today);
  const until = kstMidnight(addDays(today, UPCOMING_DAYS));
  const tags = [...HOME_TEAMS[team]];
  const mine = { AND: [visibleTo(member.id), ofTeam(team)] };
  const cohort = await currentCohort(now);
  const [upcoming, todo, meetings, timeline, pastRows, links, people, members] = await Promise.all([
    prisma.opsTask.findMany({
      where: { ...mine, kind: { in: ["schedule", "meeting"] }, startsAt: { lt: until }, OR: [{ startsAt: { gte: from } }, { endsAt: { gte: from } }] },
      orderBy: { startsAt: "asc" },
    }),
    prisma.opsTask.findMany({
      where: { ...mine, kind: "work", status: { not: "done" } },
      orderBy: [{ startsAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 50,
    }),
    // 회의록: 이 팀 회의(이번 기수), 최근 것부터.
    prisma.opsTask.findMany({
      where: { kind: "meeting", teams: { hasSome: tags }, ...(cohort ? { cohort: { gte: cohort } } : {}), startsAt: { not: null } },
      orderBy: { startsAt: "desc" },
      take: 8,
    }),
    // 타임라인: 이번 기수 이 팀의 일정·업무 전체(노션 TIMELINE & TASKS).
    prisma.opsTask.findMany({
      where: { kind: { not: "meeting" }, teams: { hasSome: tags }, ...(cohort ? { cohort: { gte: cohort } } : {}) },
      orderBy: [{ startsAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 300,
    }),
    // 지난 기수 이맘때 후보: 이 팀의 지난 해 일정·업무·회의.
    prisma.opsTask.findMany({
      where: { teams: { hasSome: tags }, startsAt: { lt: kstMidnight(addDays(today, -7)) }, ...(cohort ? { cohort: { lt: cohort } } : {}) },
      select: { id: true, title: true, kind: true, cohort: true, startsAt: true },
    }),
    prisma.opsLink.findMany({ where: { team: { in: [team, "ALL"] } }, orderBy: [{ team: "asc" }, { createdAt: "asc" }] }),
    memberNames(),
    teamMembers(team),
  ]);
  const names = new Map(people.map((p) => [p.id, p.displayName]));
  const ser = (t: OpsTask) => ({ ...serialize(t, names), notionUrl: notionUrl(t.notionPageId) });

  // 지난 기수 이맘때: 이맘때(1주 전~6주 뒤) 일이 있는 가장 최근 기수 하나를 골라 그 일들을 올해 날짜로.
  const seasonal = pastRows.flatMap((t) => {
    const day = kstDate(t.startsAt!);
    const shift = inSeason(day, today);
    return shift ? [{ ...t, day, moved: `${Number(day.slice(0, 4)) + shift}${day.slice(4)}` }] : [];
  });
  const lastCohort = Math.max(...seasonal.map((t) => t.cohort ?? 0), 0) || null;
  const previous = seasonal
    .filter((t) => (t.cohort ?? 0) === (lastCohort ?? 0))
    .sort((a, b) => a.moved.localeCompare(b.moved))
    .slice(0, 30)
    .map((t) => ({ id: t.id, title: carryOver(t.title), kind: t.kind, startsAt: t.moved, originalDate: t.day }));

  return {
    me: member.id,
    today,
    cohort,
    upcoming: upcoming.map(ser),
    todo: todo.map(ser),
    meetings: meetings.map(ser),
    timeline: timeline.map(ser),
    previous: { cohort: lastCohort, tasks: previous },
    links: links.map((l) => ({ id: l.id, title: l.title, url: l.url, kind: l.kind, common: l.team === "ALL" })),
    members,
    // 담당자 고르기 명단: 지금 액팅만(관리자 계정·알럼나이는 뺀다). groups는 "@gh"·"@dh" 같은 묶음 키.
    people: people
      .filter((p) => p.role === "acting")
      .map((p) => ({ id: p.id, name: p.displayName, hint: p.claimedPersonEntry ? `${p.claimedPersonEntry.cohort}기` : undefined, groups: groupsOf(p.role, p.opsRoles.map((r) => r.opsRole)) })),
    groups: Object.entries(ASSIGN_GROUPS).map(([key, g]) => ({ key, label: g.label })),
  };
}

/** 자료 링크 더하기·지우기(그 팀 홈에 들어올 수 있는 사람). */
export async function addLink(member: MemberWithOpsRoles, team: HomeTeam, input: { title: string; url: string }) {
  assertHome(member, team);
  return prisma.opsLink.create({ data: { team, title: input.title, url: input.url, createdById: member.id } });
}
export async function removeLink(member: MemberWithOpsRoles, id: string) {
  const link = await prisma.opsLink.findUnique({ where: { id } });
  if (!link) throw new ApiError("NOT_FOUND", "링크를 찾을 수 없어요.");
  if (link.team === "ALL" ? member.role !== "admin" : !canUseHome(member.role, member.opsRoles.map((r) => r.opsRole), link.team as HomeTeam))
    throw new ApiError("FORBIDDEN", "이 링크는 지울 수 없어요.");
  await prisma.opsLink.delete({ where: { id } });
}

export type TaskInput = {
  title: string;
  kind: OpsTaskKind;
  team: HomeTeam;
  date: string | null;
  time: string | null;
  endDate: string | null;
  assigneeIds: string[];
};

function when(input: Pick<TaskInput, "date" | "time" | "endDate">) {
  if (!input.date) return { startsAt: null, endsAt: null, allDay: true };
  const allDay = !input.time;
  const startsAt = allDay ? kstMidnight(input.date) : new Date(`${input.date}T${input.time}:00+09:00`);
  return { startsAt, endsAt: input.endDate && input.endDate > input.date ? kstMidnight(input.endDate) : null, allDay };
}

function assertHome(member: MemberWithOpsRoles, team: HomeTeam) {
  if (!canUseHome(member.role, member.opsRoles.map((r) => r.opsRole), team)) throw new ApiError("FORBIDDEN", "이 팀 홈은 팀원과 회장·부회장만 볼 수 있어요.");
}

export async function createTask(member: MemberWithOpsRoles, input: TaskInput) {
  assertHome(member, input.team);
  const assigneeIds = await checkAssignees(member, input.assigneeIds);
  return prisma.opsTask.create({
    data: { title: input.title, kind: input.kind, teams: [input.team], ...when(input), assigneeIds, createdById: member.id },
  });
}

/** 고치기·지우기: 담당자, 만든 사람, 관리자. */
async function editable(member: MemberWithOpsRoles, id: string) {
  const task = await prisma.opsTask.findUnique({ where: { id } });
  if (!task) throw new ApiError("NOT_FOUND", "할 일을 찾을 수 없어요.");
  if (member.role !== "admin" && !task.assigneeIds.includes(member.id) && task.createdById !== member.id)
    throw new ApiError("FORBIDDEN", "담당자만 고칠 수 있어요.");
  return task;
}

export async function updateTask(member: MemberWithOpsRoles, id: string, patch: Partial<Omit<TaskInput, "team">> & { status?: OpsTaskStatus }) {
  await editable(member, id);
  return prisma.opsTask.update({
    where: { id },
    data: {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.kind ? { kind: patch.kind } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.date !== undefined ? when({ date: patch.date, time: patch.time ?? null, endDate: patch.endDate ?? null }) : {}),
      ...(patch.assigneeIds ? { assigneeIds: await checkAssignees(member, patch.assigneeIds), otherAssignees: [] } : {}),
    },
  });
}

export async function deleteTask(member: MemberWithOpsRoles, id: string) {
  await editable(member, id);
  await prisma.opsTask.delete({ where: { id } });
}

const HOME_APP = { DH: "dhHome", HR: "hrHome", PR: "prHome", NUT: "nutHome" } as const;

/** 사이드바 알림: 팀 홈마다 1주일 안에 해야 하는(지난 것 포함) 내 업무 개수. 키는 사이드바 화면 키(dhHome 등). */
export async function dueSoonCounts(member: MemberWithOpsRoles, now = new Date()) {
  const limit = kstMidnight(addDays(kstDate(now), 8)); // 오늘부터 7일 뒤 끝까지
  const roles = member.opsRoles.map((r) => r.opsRole);
  const out: Partial<Record<(typeof HOME_APP)[HomeTeam], number>> = {};
  for (const team of Object.keys(HOME_APP) as HomeTeam[]) {
    if (!canUseHome(member.role, roles, team)) continue;
    const n = await prisma.opsTask.count({
      where: {
        assigneeIds: { has: member.id },
        kind: "work",
        status: { not: "done" },
        teams: { hasSome: [...HOME_TEAMS[team]] },
        OR: [{ endsAt: { lt: limit } }, { endsAt: null, startsAt: { lt: limit } }],
      },
    });
    if (n) out[HOME_APP[team]] = n;
  }
  return out;
}
