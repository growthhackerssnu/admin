// Slack 사용자 그룹을 어드민 명단에 맞춘다. 10분마다(notionMemberSync.ts), 그리고 직책·기수·프로젝트를 바꾼 직후에 돈다.
//   팀 그룹(@dh @hr @pr @edu, @president @cm @dhm @hrm @prm @edm, @staff): 직책이 있으면 넣고 없어지면 뺀다. 인수인계 중엔 두 기수가 다 있다.
//   @pm: 이번 분기 프로젝트의 PM만. 분기가 바뀌면 지난 PM이 빠진다.
//   기수 그룹(@gh-21)과 전체(@gh): 넣기만 한다. 새 기수가 Slack에 처음 들어오면 기수 그룹을 만든다.
//   프로젝트 그룹(@infocz): 지금 프로젝트의 PM·참여인원과 똑같이. 같은 기업을 다시 수주하면 그 분기가 시작될 때 지난 팀이 빠지고 새 팀이 들어간다.
//     없으면 기업 영문명으로 만든다. 프로젝트가 끝난 뒤엔 다음 수주까지 그대로 둔다.
// Slack 초대 API는 Enterprise 전용이라, 사람이 워크스페이스에 들어온 뒤 다음 주기에 그룹에 들어간다.
// 어드민 회원인지 모르는 Slack 계정과 꺼 둔 그룹은 건드리지 않는다.
import type { OpsRole } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { slackApi } from "@/hr/lib/slack";
import { getAllWhitepapers } from "@/hr/lib/whitepapers";

const TEAM_GROUPS: Record<string, readonly OpsRole[]> = {
  dh: ["external_lead", "external_member"],
  hr: ["hr_lead", "hr_member"],
  pr: ["pr_lead", "pr_member"],
  edu: ["edu_lead", "edu_member"],
  president: ["president", "vice_president"],
  cm: ["treasurer"],
  dhm: ["external_lead"],
  hrm: ["hr_lead"],
  prm: ["pr_lead"],
  edm: ["edu_lead"],
  // 운영진: 교육팀장은 들어가지 않는다(노션 "운영진" 보기와 같다).
  staff: ["president", "vice_president", "treasurer", "external_lead", "hr_lead", "pr_lead"],
};
export const ALL_GROUP = "gh";
const PM_GROUP = "pm";
const cohortHandle = (cohort: number) => `gh-${cohort}`;
const isReserved = (handle: string) => handle in TEAM_GROUPS || handle === ALL_GROUP || /^gh-\d+$/.test(handle) || ["here", "channel", "everyone", PM_GROUP].includes(handle);

/** "Theta One" → "thetaone" */
export const groupHandle = (nameEn: string) => nameEn.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 21);

export type SlackUser = { id: string; email: string; name: string };
/** otherEmail: 가입 이메일과 다른, NUT 명단에 적힌 이메일(대개 Slack·드라이브에 쓰는 학교 메일). */
export type GroupMember = { id: string; email: string; otherEmail?: string | null; name: string; personId: string | null; cohort: number | null; acting: boolean; roles: OpsRole[] };
export type SlackGroup = { id: string; handle: string; name: string; enabled: boolean; users: string[] };
/** quarter: 연*4+분기. nameEn이 없으면 이미 있는 그룹만 맞춘다. */
export type ProjectGroup = { company: string; nameEn: string | null; quarter: number; personIds: string[]; pmIds: string[] };
export type GroupChange = { handle: string; id: string | null; name: string; users: string[]; added: string[]; removed: string[] };

type MemberRow = {
  id: string;
  email: string;
  displayName: string;
  role: string;
  opsRoles: { opsRole: OpsRole }[];
  claimedPersonEntry: { cohortNormalized: string | null; notionPageId: string; nutRefundAccount?: { email: string | null } | null } | null;
};
export const toGroupMember = (m: MemberRow): GroupMember => ({
  id: m.id,
  email: m.email,
  otherEmail: m.claimedPersonEntry?.nutRefundAccount?.email ?? null,
  name: m.displayName,
  personId: m.claimedPersonEntry?.notionPageId ?? null,
  cohort: Number(m.claimedPersonEntry?.cohortNormalized) || null,
  acting: m.role === "acting",
  roles: m.opsRoles.map((r) => r.opsRole),
});

/** 그 사람이 쓰는 이메일(소문자). 가입 이메일이 먼저다. */
export const emailsOf = (m: GroupMember) => [m.email, m.otherEmail].flatMap((email) => (email ? [email.trim().toLowerCase()] : []));

/** 회원 → Slack 계정. 이메일(가입, NUT 명단 순)이 먼저고, 다르면 이름이 양쪽에서 하나뿐일 때만 잇는다. */
export function matchSlackUsers(members: GroupMember[], users: SlackUser[]): Map<string, string> {
  const out = new Map<string, string>();
  const byEmail = new Map(users.filter((u) => u.email).map((u) => [u.email.toLowerCase(), u.id]));
  for (const m of members) {
    const id = emailsOf(m).flatMap((email) => byEmail.get(email) ?? [])[0];
    if (id) out.set(m.id, id);
  }
  const taken = new Set(out.values());
  // Slack 이름은 "홍길동_GH"로 쓰는 것이 학회 규칙이다.
  const plain = (name: string) => name.trim().replace(/_GH$/i, "");
  const only = <T extends { name: string }>(list: T[], name: string) => {
    const same = list.filter((x) => plain(x.name) === name);
    return same.length === 1 ? same[0]! : null;
  };
  for (const m of members) {
    const name = plain(m.name);
    const user = out.has(m.id) || !name || !only(members, name) ? null : only(users, name);
    if (user && !taken.has(user.id)) out.set(m.id, user.id);
  }
  return out;
}

/** 기업의 그룹. 이름(한글 기업명)으로 먼저 찾는다: 볼라는 영문명이 Vola여도 @volla. */
export function findProjectGroup<T extends { handle: string; name: string }>(groups: T[], company: string, nameEn: string | null): T | undefined {
  const own = groups.filter((g) => !isReserved(g.handle));
  const handle = groupHandle(nameEn ?? "");
  return own.find((g) => g.name === company) ?? (handle ? own.find((g) => g.handle === handle) : undefined);
}

/** 지금 그룹과 명단을 비교해 바꿀 것만. quarter: 이번 분기(연*4+분기) */
export function planGroups(groups: SlackGroup[], members: GroupMember[], slackIds: Map<string, string>, projects: ProjectGroup[], quarter: number): GroupChange[] {
  const changes: GroupChange[] = [];
  const idsOf = (list: GroupMember[]) => [...new Set(list.flatMap((m) => slackIds.get(m.id) ?? []))];
  const known = new Set(slackIds.values());
  const acting = members.filter((m) => m.acting);

  const update = (group: SlackGroup, wanted: string[], exact: boolean) => {
    if (!group.enabled || !wanted.length) return; // Slack은 그룹을 비울 수 없다
    const added = wanted.filter((id) => !group.users.includes(id));
    const removed = exact ? group.users.filter((id) => known.has(id) && !wanted.includes(id)) : [];
    if (!added.length && !removed.length) return;
    const users = [...group.users.filter((id) => !removed.includes(id)), ...added];
    changes.push({ handle: group.handle, id: group.id, name: group.name, users, added, removed });
  };
  const byHandle = (handle: string) => groups.find((g) => g.handle === handle);
  const create = (handle: string, name: string, users: string[]) =>
    users.length && changes.push({ handle, id: null, name, users, added: users, removed: [] });

  for (const [handle, roles] of Object.entries(TEAM_GROUPS)) {
    const group = byHandle(handle);
    if (group) update(group, idsOf(acting.filter((m) => m.roles.some((r) => roles.includes(r)))), true);
  }
  const personKey = (id: string) => id.replace(/-/g, "");
  const idsOfPeople = (personIds: string[]) => {
    const people = new Set(personIds.map(personKey));
    return idsOf(members.filter((m) => m.personId && people.has(personKey(m.personId))));
  };
  const pm = byHandle(PM_GROUP);
  if (pm) update(pm, idsOfPeople(projects.filter((p) => p.quarter === quarter).flatMap((p) => p.pmIds)), true);
  const all = byHandle(ALL_GROUP);
  if (all) update(all, idsOf(acting), false);
  for (const cohort of new Set(acting.flatMap((m) => m.cohort ?? []))) {
    const wanted = idsOf(acting.filter((m) => m.cohort === cohort));
    const group = byHandle(cohortHandle(cohort));
    if (group) update(group, wanted, false);
    else create(cohortHandle(cohort), `${cohort}기`, wanted);
  }

  // 같은 기업의 프로젝트가 여럿이면 가장 이른 분기(지금 하는 것)의 팀. 같은 분기에 둘(정규·사이드)이면 한 그룹에 모은다.
  const byCompany = new Map<string, ProjectGroup>();
  for (const p of projects) {
    const same = byCompany.get(p.company);
    if (!same || p.quarter < same.quarter) byCompany.set(p.company, p);
    else if (p.quarter === same.quarter) byCompany.set(p.company, { ...same, personIds: [...same.personIds, ...p.personIds] });
  }
  for (const { company, nameEn, personIds } of byCompany.values()) {
    const wanted = idsOfPeople(personIds);
    const handle = groupHandle(nameEn ?? "");
    const group = findProjectGroup(groups, company, nameEn);
    if (group) update(group, wanted, true);
    else if (handle && !isReserved(handle) && !changes.some((c) => c.handle === handle)) create(handle, company, wanted);
  }
  return changes;
}

/** 워크스페이스의 사람들(봇·게스트·탈퇴 제외). 못 읽으면 null. */
export async function slackUsers(): Promise<SlackUser[] | null> {
  type Raw = { id: string; deleted?: boolean; is_bot?: boolean; is_restricted?: boolean; real_name?: string; profile?: { email?: string; real_name?: string } };
  const out: SlackUser[] = [];
  let cursor = "";
  do {
    const res = await slackApi("users.list", { limit: 200, ...(cursor ? { cursor } : {}) });
    if (!res.ok) return null;
    for (const u of res.members as Raw[])
      // 게스트는 그룹에 넣을 수 없다.
      if (!u.deleted && !u.is_bot && !u.is_restricted && u.id !== "USLACKBOT")
        out.push({ id: u.id, email: u.profile?.email ?? "", name: u.profile?.real_name ?? u.real_name ?? "" });
    cursor = (res.response_metadata as { next_cursor?: string } | undefined)?.next_cursor ?? "";
  } while (cursor);
  return out;
}

function thisQuarter(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return { year: kst.getUTCFullYear(), quarter: Math.floor(kst.getUTCMonth() / 3) + 1 };
}

// 이번 분기부터의 프로젝트.
async function projectGroups({ year, quarter }: { year: number; quarter: number }): Promise<ProjectGroup[]> {
  const rows = await prisma.pastProject.findMany({
    where: {
      notionPageId: { not: null },
      AND: [
        { OR: [{ status: null }, { status: { not: "cancelled" } }] },
        { OR: [{ year: { gt: year } }, { year, quarter: { gte: quarter } }] },
      ],
    },
    select: { notionPageId: true, year: true, quarter: true, company: { select: { name: true, nameEn: true } } },
  });
  if (!rows.length) return [];
  const key = (id: string) => id.replace(/-/g, "");
  const papers = new Map((await getAllWhitepapers()).map((w) => [key(w.notionPageId), w]));
  return rows.map((r) => {
    const people = papers.get(key(r.notionPageId!))?.members ?? [];
    return {
      company: r.company.name,
      nameEn: r.company.nameEn,
      quarter: r.year! * 4 + r.quarter!,
      personIds: people.map((m) => m.notionPageId),
      pmIds: people.filter((m) => m.isPm).map((m) => m.notionPageId),
    };
  });
}

export async function syncSlackGroups({ dryRun = false } = {}): Promise<{ changes: GroupChange[]; failed: string[]; unmatched: string[] } | null> {
  if (!process.env.SLACK_GHEDIN_BOT_TOKEN) return null;
  const now = thisQuarter();
  const [users, listed, rows, projects] = await Promise.all([
    slackUsers(),
    slackApi("usergroups.list", { include_users: true, include_disabled: true }),
    prisma.member.findMany({
      where: { active: true, master: false },
      include: { opsRoles: true, claimedPersonEntry: { select: { cohortNormalized: true, notionPageId: true, nutRefundAccount: { select: { email: true } } } } },
    }),
    projectGroups(now),
  ]);
  if (!users || !listed.ok) return null;
  const groups = (listed.usergroups as { id: string; handle: string; name: string; date_delete?: number; users?: string[] }[]).map((g) => ({
    id: g.id,
    handle: g.handle,
    name: g.name,
    enabled: !g.date_delete,
    users: g.users ?? [],
  }));
  const members = rows.map(toGroupMember);
  const slackIds = matchSlackUsers(members, users);
  const changes = planGroups(groups, members, slackIds, projects, now.year * 4 + now.quarter);
  const unmatched = members.filter((m) => m.acting && !slackIds.has(m.id)).map((m) => `${m.cohort ?? "?"}기 ${m.name}`);
  const failed: string[] = [];
  if (!dryRun)
    for (const change of changes) {
      let id = change.id;
      if (!id) {
        const made = await slackApi("usergroups.create", { name: change.name, handle: change.handle });
        id = made.ok ? (made.usergroup as { id: string }).id : null;
        if (!id) failed.push(`@${change.handle}: ${made.error}`);
      }
      if (!id) continue;
      const res = await slackApi("usergroups.users.update", { usergroup: id, users: change.users.join(",") });
      if (!res.ok) failed.push(`@${change.handle}: ${res.error}`);
    }
  return { changes, failed, unmatched };
}

/** 응답을 기다리게 하지 않는다. 실패하면 다음 주기가 다시 맞춘다. */
export function scheduleSlackGroups(): void {
  void syncSlackGroups().catch((err) => console.error("[slack-groups] 맞추기 실패", err));
}
