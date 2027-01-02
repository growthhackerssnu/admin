import { prisma } from "@/lib/prisma";
import { readSiteContent } from "@/lib/siteContent";
import { cancelledProjectPages } from "@/dh/lib/projects";
import { canReviewEditRequests } from "@/hr/lib/auth";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { getPeopleList, getPersonDetail, type PersonSummary } from "@/hr/lib/peopleCache";
import { loadPublicProjects, type PublicBlock, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { getProjectTextLinks, getWhitepaperList, quarterKey } from "@/hr/lib/whitepapers";
import { currentOperatingCohort } from "@/nut/lib/attendance";

const norm = (id: string) => id.replace(/-/g, "");

// 홈페이지(/site)의 프로젝트·멤버는 따로 적지 않고 이미 있는 데이터를 그대로 읽는다.
//   - 프로젝트: 프로젝트 앱이 "누구에게나" 보여주는 공개 소개(publicProjects.ts — /pr에서 PR팀이 쓴다)만.
//     백서(Notion 본문·한 줄 설명·참여자 등 내부 문서)는 외부 사이트에 절대 내보내지 않는다.
//   - 멤버: 그핵드인 명단 전체(Notion People, 서버 캐시 5분) — ghsnu.com MEMBERS처럼 기수 탭·더보기로 다 보인다.
//     지금 acting인 회원(core.members, 가입 때 인증한 people_directory 항목으로 찾음)이 맨 앞에 온다.
//   - 회장단: 홈페이지 내용의 "현재 운영 기수"(term.cohort) 회장·부회장 — 인사말 사진·이름과 첫 화면 연락처에 쓴다.
// 홈페이지 내용(JSON)에는 숨길 항목과 운영 기수만 둔다. 멤버는 이름·기수·직책·소속팀·학과·사진 말고는 내보내지 않는다
// (전화번호는 회장단만 — 원본 홈페이지에도 공개돼 있던 연락처다).

export type SiteProject = {
  id: string;
  title: string; // "25-2Q | 밸런스히어로"
  nameEn: string | null; // 상세 제목에서 한글명 뒤에 붙는 영문명. 라벨을 그대로 쓰면 null
  headline: string;
  thumbnailUrl: string | null;
  blocks: PublicBlock[];
  hidden: boolean;
};
export type SitePerson = {
  id: string;
  name: string;
  cohort: number;
  // 노션 "직책"의 앞부분("총무 / 내부운영팀장" → "총무"). 직책이 없으면 null.
  position: string | null;
  acting: boolean;
  department: string[];
  studentId: number | null;
  // 노션 "소속팀"을 홈페이지 이름으로("PR" → "PR팀"). 모르는 값(NUT 등)은 뺀다. 검색 제목에 쓴다.
  teams: string[];
  photo: string | null;
  hidden: boolean;
};
export type SiteLeader = { name: string; photo: string | null; phone: string | null; email: string | null };
export type SiteLeaders = { cohort: number; president: SiteLeader | null; vicePresidents: SiteLeader[] };
// termCohort: /pr에서 정한 현재 운영 기수. 정한 적이 없으면 null(→ 오늘 기준 운영 기수, currentOperatingCohort).
export type SiteSettings = { hiddenProjects: string[]; hiddenPeople: string[]; termCohort: number | null };

// 직책이 있는 사람을 이 순서로 맨 앞에(ghsnu.com MEMBERS와 같은 순서).
// 값은 노션 "직책" 그대로(portal/lib/notionOpsRoles.ts의 NOTION_POSITION).
const POSITION_ORDER = ["회장", "부회장", "총무/내부운영팀장", "대외협력팀장", "HR팀장", "교육팀장", "PR팀장"];
// 홈페이지에 보이는 직책: 노션 "직책"의 앞부분. 17기까지는 총무를 "내부운영팀장"이라 불렀다.
export function publicTitle(cohort: number, position: string | null): string | null {
  const title = position?.split("/")[0]!.trim() || null;
  return title === "총무" && cohort < 18 ? "내부운영팀장" : title;
}

// 노션 "소속팀" 값(portal/lib/notionOpsRoles.ts의 NOTION_TEAM) → 홈페이지에 쓰는 팀 이름.
const TEAM_NAME: Record<string, string> = { DH: "대외협력팀", HR: "HR팀", PR: "PR팀", EDU: "교육팀" };
export function publicTeams(team: string[]): string[] {
  return [...new Set(team.map((t) => TEAM_NAME[t.trim()]).filter((t): t is string => Boolean(t)))];
}

const positionRank = (position: string | null) => {
  if (!position) return Number.MAX_SAFE_INTEGER;
  const index = POSITION_ORDER.indexOf(position.replace(/\s/g, ""));
  return index === -1 ? POSITION_ORDER.length : index;
};

// 홈페이지 저장(PUT /api/v1/site)은 admin과 PR팀(팀장·팀원)만. 승인 큐와 같은 기준이다.
export const siteEditAccess = {
  allow: (member: MemberWithOpsRoles) => canReviewEditRequests(member),
  message: "홈페이지 수정은 관리자와 PR 팀만 할 수 있습니다.",
};

export function settingsFrom(content: unknown): SiteSettings {
  const c = (content ?? {}) as { projects?: { hidden?: unknown }; members?: { hidden?: unknown }; term?: { cohort?: unknown } };
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  const cohort = c.term?.cohort;
  return {
    hiddenProjects: strings(c.projects?.hidden),
    hiddenPeople: strings(c.members?.hidden),
    termCohort: typeof cohort === "number" && Number.isInteger(cohort) && cohort > 0 ? cohort : null,
  };
}

/**
 * 현재 운영 기수: /pr에서 정한 값, 없으면 acting인 기수 중 가장 오래된 기수(새 기수는 선출만 됐고 임기 전이다).
 * acting이 하나도 없으면 오늘 기준 운영 기수.
 */
export function operatingCohortOf(people: PersonSummary[], acting: Set<string>, settings: SiteSettings): number {
  if (settings.termCohort) return settings.termCohort;
  const actingIds = new Set([...acting].map(norm));
  const cohorts = people.filter((p) => actingIds.has(norm(p.notionPageId))).map((p) => p.cohort);
  return cohorts.length ? Math.min(...cohorts) : currentOperatingCohort();
}

// '운영 기수 변경'으로 정한 기수(portal/lib/cohortSwitch.ts의 상태 행).
export const COHORT_SWITCH_KEY = "cohort-switch";

/**
 * 안에서 쓰는 운영 기수: 회원 관리의 '운영 기수 변경'으로 정한 기수. 재무 반기·모집 기수·대협 메일 발신자·내부 알림·Notion이 따른다.
 * 정한 적이 없거나 그 기수가 이미 졸업했으면 밖에 보이는 기수(loadSiteCohort)와 같다 — 안이 밖보다 뒤처지는 일은 없다.
 */
export async function loadOperatingCohort(db: Pick<typeof prisma, "prSiteContent" | "member" | "peopleCache"> = prisma): Promise<number> {
  const [row, site] = await Promise.all([db.peopleCache.findUnique({ where: { key: COHORT_SWITCH_KEY } }), loadSiteCohort(db)]);
  return Math.max(site, Number((row?.data as { to?: number } | undefined)?.to) || 0);
}

/**
 * 밖에 보이는 기수(홈페이지 회장단·직책): '기수 졸업'을 해야 넘어간다.
 * DB만으로 구한다(operatingCohortOf와 같은 기준, 노션 명단 없이).
 * /pr에서 정한 값, 없으면 활성 acting 회원 중 가장 오래된 기수, 그것도 없으면 오늘 기준.
 */
export async function loadSiteCohort(db: Pick<typeof prisma, "prSiteContent" | "member"> = prisma): Promise<number> {
  const [acting, site] = await Promise.all([
    db.member.findMany({
      where: { active: true, role: "acting" },
      select: { claimedPersonEntry: { select: { cohortNormalized: true } } },
    }),
    readSiteContent("home", db),
  ]);
  const cohorts = acting.map((m) => Number(m.claimedPersonEntry?.cohortNormalized)).filter((c) => Number.isInteger(c) && c > 0);
  return settingsFrom(site?.data).termCohort ?? (cohorts.length ? Math.min(...cohorts) : currentOperatingCohort());
}

/** acting: 지금 acting인 회원의 Notion People 페이지 ID들. */
export function toSitePeople(people: PersonSummary[], acting: Set<string>, settings: SiteSettings): SitePerson[] {
  const actingIds = new Set([...acting].map(norm));
  const isActing = (person: PersonSummary) => actingIds.has(norm(person.notionPageId));
  const operating = operatingCohortOf(people, acting, settings);
  // 운영 기수와 그 이전 기수(알럼나이 포함)는 직책을 보여 주고 같은 기수 안에서 직책 순으로 둔다.
  // 운영 기수보다 새 기수는 선출만 됐고 임기 전이라 직책을 보여 주지 않고 이름순으로만 둔다.
  const shownPosition = (person: PersonSummary) =>
    (person.cohort <= operating && publicTitle(person.cohort, person.position)) || null;
  const rank = (person: PersonSummary) => positionRank(shownPosition(person) && person.position);
  return [...people]
    // ghsnu.com MEMBERS와 같은 순서: acting(기수 오름차순) 다음 알럼나이(최근 기수부터). 같은 기수 안에서는 임원 → 이름순.
    .sort((a, b) => {
      const actingA = isActing(a);
      const actingB = isActing(b);
      if (actingA !== actingB) return actingA ? -1 : 1;
      return (actingA ? a.cohort - b.cohort : b.cohort - a.cohort) || rank(a) - rank(b) || a.name.localeCompare(b.name, "ko");
    })
    .map((person) => ({
      id: person.notionPageId,
      name: person.name,
      cohort: person.cohort,
      // 임기 전 새 기수에겐 당선 직책을 붙이지 않는다.
      position: shownPosition(person),
      acting: isActing(person),
      department: person.department,
      // 배포 직후 남은 옛 캐시 행엔 학번이 없다.
      studentId: person.studentId ?? null,
      // 배포 직후 남은 옛 캐시 행엔 소속팀이 없을 수 있다.
      teams: publicTeams(person.team ?? []),
      photo: person.profileImageUrl,
      hidden: settings.hiddenPeople.includes(person.notionPageId),
    }));
}

// 노션 "직책"의 앞부분이 회장/부회장인지("부회장 / PR팀장" → 부회장).
const office = (position: string | null) => position?.split("/")[0]!.trim() ?? null;

/** 운영 기수(cohort)의 회장·부회장. contacts: People 페이지 ID → people_directory의 전화번호·이메일. */
export function toSiteLeaders(
  people: PersonSummary[],
  cohort: number,
  contacts: Map<string, { phone: string | null; email: string | null }>,
): SiteLeaders {
  // 지난 기수로 정해도 맞게 나오도록 acting 여부는 보지 않는다(노션 직책은 그 사람 기수의 이력).
  const leader = (p: PersonSummary): SiteLeader => {
    const contact = contacts.get(norm(p.notionPageId));
    return { name: p.name, photo: p.profileImageUrl, phone: contact?.phone || null, email: contact?.email || null };
  };
  const of = (title: string) =>
    people.filter((p) => p.cohort === cohort && office(p.position) === title).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const president = of("회장")[0];
  return { cohort, president: president ? leader(president) : null, vicePresidents: of("부회장").map(leader) };
}

async function getSiteLeaders(people: PersonSummary[], acting: Set<string>, settings: SiteSettings) {
  const cohort = operatingCohortOf(people, acting, settings);
  const leaderIds = people
    .filter((p) => p.cohort === cohort && ["회장", "부회장"].includes(office(p.position) ?? ""))
    .map((p) => p.notionPageId);
  const rows = leaderIds.length
    ? await prisma.peopleDirectory.findMany({
        where: { notionPageId: { in: leaderIds } },
        select: { notionPageId: true, phone: true, knownEmail: true },
      })
    : [];
  const contacts = new Map(rows.map((r) => [norm(r.notionPageId), { phone: r.phone, email: r.knownEmail }]));
  return toSiteLeaders(people, cohort, contacts);
}

// 라벨 "26-3Q | 워프스페이스", "25-3Q Side | 1SelfWorld"의 분기로 최신순, 같은 분기에선 정규 먼저·사이드 뒤.
const isSide = (label: string) => /\bSide\b/i.test(label.split("|")[0] ?? "");
// 25-4Q까지의 라벨은 옛 홈페이지에서 영문명으로 가져왔다("25-2Q | BalanceHero"). 홈페이지에는 한글명으로 보인다.
// 영문 표기가 공식 이름처럼 쓰이는 기업은 라벨 그대로 둔다. 프론트 src/site/content.ts와 같은 규칙.
const KEEP_LABEL = new Set(["365mc", "s-oil"]);
export function siteProjectName(p: Pick<PublicProjectRecord, "label" | "nameKo" | "nameEn">): { title: string; nameEn: string | null } {
  const bar = p.label.indexOf("|");
  const name = p.label.slice(bar + 1).trim();
  const ko = p.nameKo?.trim();
  const en = p.nameEn?.trim();
  if (!ko || KEEP_LABEL.has(name.toLowerCase())) return { title: p.label, nameEn: null };
  const korean = name === ko || name.toLowerCase() === en?.toLowerCase();
  if (!korean) return { title: p.label, nameEn: null };
  return { title: bar < 0 ? ko : `${p.label.slice(0, bar).trim()} | ${ko}`, nameEn: en && en !== ko ? en : null };
}
export function toSiteProjects(records: PublicProjectRecord[], settings: SiteSettings): SiteProject[] {
  return [...records]
    .sort((a, b) => quarterKey(b.label) - quarterKey(a.label) || Number(isSide(a.label)) - Number(isSide(b.label)))
    .map((p) => ({
      id: p.notionPageId,
      ...siteProjectName(p),
      headline: p.headline.join(" "),
      thumbnailUrl: p.thumbnailUrl,
      blocks: p.blocks,
      hidden: settings.hiddenProjects.includes(p.notionPageId),
    }));
}

async function actingPeopleIds() {
  const rows = await prisma.member.findMany({
    where: { role: "acting", active: true, claimedPersonEntry: { isNot: null } },
    select: { claimedPersonEntry: { select: { notionPageId: true } } },
  });
  return new Set(rows.map((row) => row.claimedPersonEntry!.notionPageId));
}

// INTRODUCTION 숫자. 프로젝트는 PR팀 기준 "25-1학기(25-2Q)까지 64개"에서 출발해
// 노션 Projects에 그 뒤 분기로 생긴 프로젝트를 더한다(노션엔 그 전 기록이 다 있진 않다).
const PROJECTS_THROUGH_25_2Q = 64;
// 협업 기업 수는 노션 Projects 행마다 이어진 기업(dh.past_projects.company_id)을 중복 없이 센 뒤,
// 노션 이전(2017~2020) 기록이 없어 DB에 없는 기업 수를 더한다. 노션 기록은 21-1Q부터라
// 25-2Q까지 노션 프로젝트가 53개, PR팀 기준 64개 → 빠진 프로젝트는 11개라 빠진 기업은 많아야 11곳이다.
// 6은 옛 홈페이지가 함께 적어 둔 "Projects 77 · 기업 57개"가 26-2Q 기록(프로젝트 78, DB 기업 51곳)과
// 맞도록 잡은 값이다. 숫자를 확인하면 이 값만 고친다(DECISIONS.md).
const COMPANIES_BEFORE_NOTION = 6;
// 학회 자체 프로젝트(GH X GH)의 기업 행. 협업 기업이 아니라 세지 않는다.
const OWN_COMPANY = /^(그로스\s?해커스|growth\s?hackers)$/i;

export function siteStats(peopleCount: number, quarters: (string | null)[], companies: { id: string; name: string }[] = []) {
  const partners = new Set(companies.filter((c) => !OWN_COMPANY.test(c.name.trim())).map((c) => c.id));
  return {
    members: peopleCount,
    projects: PROJECTS_THROUGH_25_2Q + quarters.filter((q) => quarterKey(q) > 2502).length,
    companies: COMPANIES_BEFORE_NOTION + partners.size,
  };
}

// INDUSTRIAL COLLABORATION의 Recent Projects: 모든 프로젝트의 공개 소개가 올라온 분기 중 최근 두 개.
// 하나라도 아직 안 올라온 분기는 건너뛴다(다 올라오면 저절로 넘어간다). 내부 프로젝트는 세지도 보여 주지도 않는다.
export type RecentProjects = { quarters: string[]; ids: string[] };
const RECENT_QUARTERS = 2;
export function recentProjects(
  whitepapers: { notionPageId: string; quarter: string | null }[],
  projects: Pick<SiteProject, "id" | "title">[],
  internal: Set<string>,
): RecentProjects {
  const open = new Set(projects.map((p) => norm(p.id)));
  const complete = new Map<number, boolean>();
  for (const w of whitepapers) {
    const key = quarterKey(w.quarter);
    if (key <= 0 || internal.has(norm(w.notionPageId))) continue;
    complete.set(key, (complete.get(key) ?? true) && open.has(norm(w.notionPageId)));
  }
  const keys = [...complete].filter(([, done]) => done).map(([key]) => key).sort((a, b) => b - a).slice(0, RECENT_QUARTERS);
  return {
    // 안내 문구는 시간 순서("1학기 & 여름학기"), 카드는 최근 분기부터.
    quarters: keys.map((key) => `${Math.floor(key / 100)}-${key % 100}Q`).reverse(),
    ids: keys.flatMap((key) => projects.filter((p) => quarterKey(p.title) === key && !internal.has(norm(p.id))).map((p) => p.id)),
  };
}

/** 내부 프로젝트의 노션 페이지: 학회 자체 기업의 프로젝트와, NUT 예산에서 '받는 돈 없는 내부 프로젝트'로 켠 것. */
async function internalProjectPages(): Promise<Set<string>> {
  const [rows, contracts] = await Promise.all([
    prisma.pastProject.findMany({ where: { notionPageId: { not: null } }, select: { id: true, notionPageId: true, company: { select: { name: true } } } }),
    prisma.nutProjectContract.findMany({ where: { internal: true, pastProjectId: { not: null } }, select: { pastProjectId: true } }),
  ]);
  const flagged = new Set(contracts.map((c) => c.pastProjectId));
  return new Set(rows.filter((r) => OWN_COMPANY.test(r.company.name.trim()) || flagged.has(r.id)).map((r) => norm(r.notionPageId!)));
}

// 노션 Projects 행(백서 목록)에 이어진 기업. 백서 목록에서 빠지는 빈 행은 세지 않는다.
async function projectCompanies(notionPageIds: string[]) {
  const ids = new Set(notionPageIds.map(norm));
  const rows = await prisma.pastProject.findMany({
    where: { notionPageId: { not: null } },
    select: { notionPageId: true, company: { select: { id: true, name: true } } },
  });
  return rows.filter((r) => ids.has(norm(r.notionPageId!))).map((r) => r.company);
}

// 초대만 되고 첫 프로필이 아직 승인 전인 사람(hr.profiles.published_at null). 홈페이지엔 안 보인다.
async function unpublishedPeople(): Promise<Set<string>> {
  const rows = await prisma.profile.findMany({ where: { publishedAt: null }, select: { notionPageId: true } });
  return new Set(rows.map((r) => norm(r.notionPageId)));
}

// records: 초안 미리보기처럼 공개 소개 목록을 따로 줄 때. 없으면 지금 공개된 목록.
export async function getSiteLists(settings: SiteSettings, draftRecords?: PublicProjectRecord[]) {
  const [records, everyone, acting, whitepapers, unpublished] = await Promise.all([
    draftRecords ?? loadPublicProjects(),
    getPeopleList({ fresh: true }), // 홈페이지 응답은 따로 60초 메모가 있다
    actingPeopleIds(),
    getWhitepaperList(),
    unpublishedPeople(),
  ]);
  const people = everyone.filter((p) => !unpublished.has(norm(p.notionPageId)));
  // 무산된 프로젝트는 프로젝트 수·협업 기업 수에서 뺀다.
  const cancelled = await cancelledProjectPages();
  const counted = whitepapers.filter((w) => !cancelled.has(norm(w.notionPageId)));
  const [companies, internal] = await Promise.all([projectCompanies(counted.map((w) => w.notionPageId)), internalProjectPages()]);
  const projects = toSiteProjects(records, settings);
  return {
    stats: siteStats(people.length, counted.map((w) => w.quarter), companies),
    records,
    projects,
    recent: recentProjects(counted, projects, internal),
    internal: projects.filter((p) => internal.has(norm(p.id))).map((p) => p.id), // 첫 화면 기업 로고 띠에서 뺀다
    people: toSitePeople(people, acting, settings),
    leaders: await getSiteLeaders(people, acting, settings),
  };
}

// 멤버 상세(ghsnu.com /MEMBERS/view와 같은 내용): 그핵드인 프로필의 Projects·Careers·Activities와 이메일·LinkedIn.
// 이메일도 원본 홈페이지처럼 보여 준다(PR팀 요청 — 그핵드인 노션 "이메일" 칸 그대로). 숨긴 사람은 /pr에서 목록에서 빼면 상세도 안 나온다.
// 목록에 보이는 사람(숨기지 않은 사람)만 준다.
export async function getSitePersonDetail(notionPageId: string, settings: SiteSettings) {
  const [everyone, acting, records, unpublished] = await Promise.all([getPeopleList({ fresh: true }), actingPeopleIds(), loadPublicProjects(), unpublishedPeople()]);
  const people = everyone.filter((p) => !unpublished.has(norm(p.notionPageId)));
  const listed = toSitePeople(people, acting, settings).filter((p) => !p.hidden);
  const index = listed.findIndex((p) => p.id.replace(/-/g, "") === notionPageId.replace(/-/g, ""));
  if (index === -1) return null;
  const detail = await getPersonDetail(listed[index]!.id);
  if (!detail) return null;
  // Projects 줄("\n"으로 나눈 순서)마다 공개 소개가 있는 프로젝트면 그 상세 페이지 id와 로고(링크 멘션용). 숨긴 프로젝트는 잇지 않는다.
  const key = (id: string) => id.replace(/-/g, "");
  const shown = new Map(
    toSiteProjects(records, settings)
      .filter((p) => !p.hidden)
      .map((p) => [key(p.id), { id: p.id, logo: p.thumbnailUrl ?? null }]),
  );
  const projectsTextLinks = (await getProjectTextLinks(detail.notionPageId, detail.projectsText)).map(
    (id) => (id && shown.get(key(id))) || null,
  );
  return {
    ...listed[index]!,
    projectsText: detail.projectsText,
    projectsTextLinks,
    careersText: detail.careersText,
    activitiesText: detail.activitiesText,
    linkedin: detail.linkedin,
    email: detail.email,
  };
}
