import { prisma } from "@/lib/prisma";
import { getPeopleList, getPersonDetail, type PersonSummary } from "@/hr/lib/peopleCache";
import { loadPublicProjects, type PublicBlock, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { quarterKey } from "@/hr/lib/whitepapers";

// 홈페이지(/site)의 프로젝트·멤버는 따로 적지 않고 이미 있는 데이터를 그대로 읽는다.
//   - 프로젝트: 프로젝트 앱이 "누구에게나" 보여주는 공개 소개(publicProjects.ts — /pr에서 PR팀이 쓴다)만.
//     백서(Notion 본문·한 줄 설명·참여자 등 내부 문서)는 외부 사이트에 절대 내보내지 않는다.
//   - 멤버: 그핵드인 명단 전체(Notion People, 서버 캐시 5분) — ghsnu.com MEMBERS처럼 기수 탭·더보기로 다 보인다.
//     지금 acting인 회원(core.members, 가입 때 인증한 people_directory 항목으로 찾음)이 맨 앞에 온다.
// 홈페이지 내용(JSON)에는 숨길 항목만 둔다. 멤버는 이름·기수·직책·학과·사진 말고는 내보내지 않는다.

export type SiteProject = {
  id: string;
  title: string;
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
  photo: string | null;
  hidden: boolean;
};
export type SiteSettings = { hiddenProjects: string[]; hiddenPeople: string[] };

// 직책이 있는 사람을 이 순서로 맨 앞에(ghsnu.com MEMBERS와 같은 순서).
// 값은 노션 "직책" 그대로(portal/lib/notionOpsRoles.ts의 NOTION_POSITION).
const POSITION_ORDER = ["회장", "부회장", "총무/내부운영팀장", "대외협력팀장", "HR팀장", "교육팀장", "PR팀장"];
const positionRank = (position: string | null) => {
  if (!position) return Number.MAX_SAFE_INTEGER;
  const index = POSITION_ORDER.indexOf(position.replace(/\s/g, ""));
  return index === -1 ? POSITION_ORDER.length : index;
};

export function settingsFrom(content: unknown): SiteSettings {
  const c = (content ?? {}) as { projects?: { hidden?: unknown }; members?: { hidden?: unknown } };
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  return {
    hiddenProjects: strings(c.projects?.hidden),
    hiddenPeople: strings(c.members?.hidden),
  };
}

/** acting: 지금 acting인 회원의 Notion People 페이지 ID들. */
export function toSitePeople(people: PersonSummary[], acting: Set<string>, settings: SiteSettings): SitePerson[] {
  const norm = (id: string) => id.replace(/-/g, "");
  const actingIds = new Set([...acting].map(norm));
  const isActing = (person: PersonSummary) => actingIds.has(norm(person.notionPageId));
  return [...people]
    // ghsnu.com MEMBERS와 같은 순서: acting(기수 오름차순 → 같은 기수 안에서 임원 → 이름순) 다음 알럼나이(최근 기수부터, 이름순).
    // 알럼나이의 노션 직책은 지난 이력이라 순서에 쓰지 않는다.
    .sort((a, b) => {
      const actingA = isActing(a);
      const actingB = isActing(b);
      if (actingA !== actingB) return actingA ? -1 : 1;
      if (actingA)
        return a.cohort - b.cohort || positionRank(a.position) - positionRank(b.position) || a.name.localeCompare(b.name, "ko");
      return b.cohort - a.cohort || a.name.localeCompare(b.name, "ko");
    })
    .map((person) => ({
      id: person.notionPageId,
      name: person.name,
      cohort: person.cohort,
      // 알럼나이에겐 지난 직책을 붙이지 않는다(ghsnu.com도 이름만).
      position: (isActing(person) && person.position?.split("/")[0]!.trim()) || null,
      acting: isActing(person),
      department: person.department,
      photo: person.profileImageUrl,
      hidden: settings.hiddenPeople.includes(person.notionPageId),
    }));
}

// 라벨 "26-3Q | 워프스페이스", "25-3Q Side | 1SelfWorld"의 분기로 최신순.
export function toSiteProjects(records: PublicProjectRecord[], settings: SiteSettings): SiteProject[] {
  return [...records]
    .sort((a, b) => quarterKey(b.label) - quarterKey(a.label))
    .map((p) => ({
      id: p.notionPageId,
      title: p.label,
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

export async function getSiteLists(settings: SiteSettings) {
  const [records, people, acting] = await Promise.all([loadPublicProjects(), getPeopleList(), actingPeopleIds()]);
  return { records, projects: toSiteProjects(records, settings), people: toSitePeople(people, acting, settings) };
}

// 멤버 상세(ghsnu.com /MEMBERS/view와 같은 내용): 그핵드인 프로필의 Projects·Careers·Activities와 LinkedIn.
// 원본 홈페이지는 이메일도 보여 주지만, 그핵드인 명단 전체를 공개 페이지에 올리는 것이라 이메일은 내보내지 않는다.
// 목록에 보이는 사람(숨기지 않은 사람)만 준다.
export async function getSitePersonDetail(notionPageId: string, settings: SiteSettings) {
  const [people, acting] = await Promise.all([getPeopleList(), actingPeopleIds()]);
  const listed = toSitePeople(people, acting, settings).filter((p) => !p.hidden);
  const index = listed.findIndex((p) => p.id.replace(/-/g, "") === notionPageId.replace(/-/g, ""));
  if (index === -1) return null;
  const detail = await getPersonDetail(listed[index]!.id);
  if (!detail) return null;
  return {
    ...listed[index]!,
    projectsText: detail.projectsText,
    careersText: detail.careersText,
    activitiesText: detail.activitiesText,
    linkedin: detail.linkedin,
  };
}
