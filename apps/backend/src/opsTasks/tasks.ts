import type { OpsRole, OpsTask, OpsTaskKind, OpsTaskStatus, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "@/portal/lib/errors";
import { ALL_TEAMS_TAG, TEAM_ROLES, canUseHome, CARRY_DAYS, HOME_TEAMS, type HomeTeam, addDays, carryOver, kstDate, kstMidnight, lastYearWindow } from "./rules";

// 팀 홈 할 일. 사람마다 자기가 담당자인 것만 보이고, 운영진 회의는 모두에게 보인다.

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
    select: { id: true, displayName: true, role: true, claimedPersonEntry: { select: { cohort: true } } },
    orderBy: { displayName: "asc" },
  });
  return rows;
}

/** 팀원 명단(노션 팀 페이지 MEMBERS처럼): 팀장 먼저, 그다음 기수·이름 순. 사진·학과는 그핵드인 프로필. */
async function teamMembers(team: HomeTeam) {
  const roles = TEAM_ROLES[team];
  const rows = await prisma.memberOpsRole.findMany({
    where: { opsRole: { in: [...roles.lead, ...roles.member] as OpsRole[] }, member: { active: true } },
    select: { opsRole: true, member: { select: { id: true, displayName: true, claimedPersonEntry: { select: { notionPageId: true } } } } },
  });
  const pageIds = rows.flatMap((r) => (r.member.claimedPersonEntry ? [r.member.claimedPersonEntry.notionPageId] : []));
  // 노션 페이지 ID는 표마다 대시 유무가 다를 수 있어 대시를 뺀 값으로 맞춘다.
  const key = (id: string) => id.replace(/-/g, "");
  const profiles = new Map(
    (
      await prisma.profile.findMany({
        where: { notionPageId: { in: [...pageIds, ...pageIds.map(key)] } },
        select: { notionPageId: true, cohort: true, department: true, profileImageUrl: true },
      })
    ).map((p) => [key(p.notionPageId), p]),
  );
  const byMember = new Map<string, { id: string; name: string; lead: boolean; edu: boolean; profileId: string | null; cohort: number | null; department: string | null; photo: string | null }>();
  for (const r of rows) {
    const pageId = r.member.claimedPersonEntry?.notionPageId ?? null;
    const prof = pageId ? profiles.get(key(pageId)) : undefined;
    const prev = byMember.get(r.member.id);
    byMember.set(r.member.id, {
      id: r.member.id,
      name: r.member.displayName,
      lead: (prev?.lead ?? false) || roles.lead.includes(r.opsRole),
      edu: (prev?.edu ?? false) || r.opsRole.startsWith("edu_"),
      profileId: pageId,
      cohort: prof?.cohort ?? null,
      department: prof?.department[0] ?? null,
      photo: prof?.profileImageUrl ?? null,
    });
  }
  return [...byMember.values()].sort(
    (a, b) => Number(b.lead) - Number(a.lead) || (a.cohort ?? 99) - (b.cohort ?? 99) || a.name.localeCompare(b.name, "ko"),
  );
}

/** 팀 홈 한 화면: 앞으로 2주 일정·회의, 아직 안 끝난 내 업무, 작년 이맘때, 담당자 고르기 명단. */
export async function teamHome(member: MemberWithOpsRoles, team: HomeTeam, now = new Date()) {
  assertHome(member, team);
  const today = kstDate(now);
  const from = kstMidnight(today);
  const until = kstMidnight(addDays(today, UPCOMING_DAYS));
  const mine = { AND: [visibleTo(member.id), ofTeam(team)] };
  const last = lastYearWindow(today);
  const [upcoming, todo, lastYear, people, members] = await Promise.all([
    prisma.opsTask.findMany({
      where: {
        ...mine,
        kind: { in: ["schedule", "meeting"] },
        startsAt: { lt: until },
        OR: [{ startsAt: { gte: from } }, { endsAt: { gte: from } }],
      },
      orderBy: { startsAt: "asc" },
    }),
    prisma.opsTask.findMany({
      where: { ...mine, kind: "work", status: { not: "done" } },
      orderBy: [{ startsAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 50,
    }),
    // 작년 같은 시기 이 팀의 일(누구 것이든). 제목·날짜만 보여주고 올해 것으로 가져올 수 있다.
    prisma.opsTask.findMany({
      where: { teams: { hasSome: [...HOME_TEAMS[team]] }, kind: { not: "meeting" }, startsAt: { gte: last.from, lt: last.to } },
      orderBy: { startsAt: "asc" },
      take: 20,
    }),
    memberNames(),
    teamMembers(team),
  ]);
  const names = new Map(people.map((p) => [p.id, p.displayName]));
  return {
    me: member.id,
    today,
    upcoming: upcoming.map((t) => serialize(t, names)),
    todo: todo.map((t) => serialize(t, names)),
    lastYear: lastYear.map((t) => ({ id: t.id, title: carryOver(t.title), kind: t.kind, startsAt: t.startsAt ? addDays(kstDate(t.startsAt), CARRY_DAYS) : null })),
    members,
    people: people.map((p) => ({ id: p.id, name: p.displayName, hint: p.claimedPersonEntry ? `${p.claimedPersonEntry.cohort}기` : undefined })),
  };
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
  const assigneeIds = input.assigneeIds.length ? [...new Set(input.assigneeIds)] : [member.id];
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
      ...(patch.assigneeIds ? { assigneeIds: patch.assigneeIds.length ? [...new Set(patch.assigneeIds)] : [member.id], otherAssignees: [] } : {}),
    },
  });
}

export async function deleteTask(member: MemberWithOpsRoles, id: string) {
  await editable(member, id);
  await prisma.opsTask.delete({ where: { id } });
}
