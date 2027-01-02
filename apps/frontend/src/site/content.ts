// 홈페이지(ghsnu.com 복제본, public/site/*.html) 편집 데이터.
// 페이지 디자인·글자는 scripts/snapshot-ghsnu.mjs가 떠 온 정적 HTML이고, 여기엔 /pr에서 바꾼 것만 둔다.
//   pages[페이지][블록 data-id] = 고친 블록 HTML (site.js가 공개 화면에서 정리한 뒤 덮어쓴다)
//   projects.hidden / members.hidden = 홈페이지에서 숨길 항목 ID
//   term.cohort = 현재 운영 기수. 이 기수의 회장·부회장이 인사말·첫 화면 연락처에 들어간다(없으면 서버가 정함).
//   boards = JOIN US의 공지(ANNOUNCEMENT)·FAQ 글. 예전엔 크리에이터링크 게시판이었다(scripts/pr/importBoards.ts로 옮김).
//   files[키] = 내려받기 버튼의 글자·파일 주소(PROCESS의 설명회 자료 = "briefing").
export type Announcement = { id: string; title: string; date: string; thumbnail: string | null; html: string };
export type FaqItem = { id: string; question: string; html: string };
export type SiteFile = { label: string; url: string };
export type SiteContent = {
  pages: Record<string, Record<string, string>>;
  projects: { hidden: string[] };
  members: { hidden: string[] };
  term?: { cohort: number };
  boards?: { announcements: Announcement[]; faq: FaqItem[] };
  files?: Record<string, SiteFile>;
};

export const EMPTY_CONTENT: SiteContent = { pages: {}, projects: { hidden: [] }, members: { hidden: [] } };

export function withDefaults(saved: unknown): SiteContent {
  const s = (saved && typeof saved === "object" ? saved : {}) as Partial<SiteContent>;
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  return {
    pages: s.pages && typeof s.pages === "object" ? s.pages : {},
    projects: { hidden: strings(s.projects?.hidden) },
    members: { hidden: strings(s.members?.hidden) },
    ...(typeof s.term?.cohort === "number" ? { term: { cohort: s.term.cohort } } : {}),
    // 서버가 저장할 때 모양을 검사한다(sanitizeBoards·sanitizeFiles) — 여기선 있으면 그대로 둔다.
    ...(s.boards && typeof s.boards === "object"
      ? { boards: { announcements: s.boards.announcements ?? [], faq: s.boards.faq ?? [] } }
      : {}),
    ...(s.files && typeof s.files === "object" ? { files: s.files } : {}),
  };
}

// 복제한 페이지(파일 이름)와 메뉴 이름. 순서는 원본 메뉴 순서.
export const SITE_PAGES = [
  { file: "index.html", page: "INTRO", label: "HOME" },
  { file: "INTRODUCTION.html", page: "INTRODUCTION", label: "ABOUT US · INTRODUCTION" },
  { file: "GREETINGS.html", page: "GREETINGS", label: "ABOUT US · GREETINGS" },
  { file: "EDUCATION.html", page: "EDUCATION", label: "ACTIVITIES · EDUCATION" },
  { file: "PROJECT.html", page: "PROJECT", label: "ACTIVITIES · PROJECTS (자동 연동)" },
  { file: "INDUSTRIAL-COLLABORATION.html", page: "INDUSTRIAL-COLLABORATION", label: "ACTIVITIES · INDUSTRIAL COLLABORATION" },
  { file: "NETWORKING.html", page: "NETWORKING", label: "ACTIVITIES · NETWORKING" },
  { file: "MEMBERS.html", page: "MEMBERS", label: "OUR PEOPLE · MEMBERS (자동 연동)" },
  { file: "ALUMNI-MESSAGE.html", page: "ALUMNI-MESSAGE", label: "OUR PEOPLE · ALUMNI MESSAGE" },
  { file: "PROCESS.html", page: "PROCESS", label: "JOIN US · PROCESS" },
  { file: "ANNOUNCEMENT.html", page: "ANNOUNCEMENT", label: "JOIN US · ANNOUNCEMENT" },
  { file: "FAQ.html", page: "FAQ", label: "JOIN US · FAQ" },
] as const;

// 프로젝트 공개 소개(백서 아님)·그핵드인에서 온 목록(apps/backend/src/pr/site.ts와 같은 모양).
export type SiteProjectBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string; bold?: true; list?: true; quote?: true }
  | { type: "image"; url: string }
  | { type: "mermaid"; code: string };
export type SiteProject = {
  id: string;
  title: string;
  nameEn: string | null;
  headline: string;
  thumbnailUrl: string | null;
  blocks: SiteProjectBlock[];
  hidden: boolean;
};
export type SitePerson = {
  id: string;
  name: string;
  cohort: number;
  position: string | null;
  acting: boolean;
  department: string[];
  teams?: string[];
  photo: string | null;
  hidden: boolean;
};
// 운영 기수의 회장단(apps/backend/src/pr/site.ts의 SiteLeaders). Notion을 못 읽으면 null.
export type SiteLeader = { name: string; photo: string | null; phone: string | null; email: string | null };
export type SiteLeaders = { cohort: number; president: SiteLeader | null; vicePresidents: SiteLeader[] };
/** recent: INDUSTRIAL COLLABORATION의 Recent Projects(서버가 고른 최근 두 분기). internal: 첫 화면 로고 띠에서 빼는 내부 프로젝트. */
export type SiteLists = { projects: SiteProject[]; people: SitePerson[]; leaders: SiteLeaders | null; recent?: { quarters: string[]; ids: string[] } | null; internal?: string[] };

// 프로젝트 공개 소개 원본(apps/backend/src/hr/lib/publicProjects.ts의 PublicProjectRecord).
// /pr에서 고치고, 홈페이지와 프로젝트 앱이 같이 읽는다. notionPageId는 연결한 백서 ID(없으면 "pr-...").
export type PublicProject = {
  notionPageId: string;
  sourceUrl: string;
  label: string;
  nameKo: string | null;
  nameEn: string | null;
  headline: string[];
  thumbnailUrl: string | null;
  blocks: SiteProjectBlock[];
};
export type WhitepaperOption = { id: string; title: string; quarter: string | null };

// 라벨 "26-3Q | 워프스페이스"의 분기로 최신순(백엔드 toSiteProjects와 같은 규칙). 편집 중 미리보기용.
const quarterKey = (label: string) => {
  const match = label.match(/^(\d{2})-(\d)Q/);
  return match ? Number(match[1]) * 100 + Number(match[2]) : -1;
};
// 영문 라벨을 한글명으로 바꾸는 규칙. 백엔드 src/pr/site.ts siteProjectName과 같다.
const KEEP_LABEL = new Set(["365mc", "s-oil"]);
export function siteProjectName(p: Pick<PublicProject, "label" | "nameKo" | "nameEn">): { title: string; nameEn: string | null } {
  const bar = p.label.indexOf("|");
  const name = p.label.slice(bar + 1).trim();
  const ko = p.nameKo?.trim();
  const en = p.nameEn?.trim();
  if (!ko || KEEP_LABEL.has(name.toLowerCase())) return { title: p.label, nameEn: null };
  const korean = name === ko || name.toLowerCase() === en?.toLowerCase();
  if (!korean) return { title: p.label, nameEn: null };
  return { title: bar < 0 ? ko : `${p.label.slice(0, bar).trim()} | ${ko}`, nameEn: en && en !== ko ? en : null };
}
export function projectsFromRecords(records: PublicProject[], hidden: string[]): SiteProject[] {
  return [...records]
    .sort((a, b) => quarterKey(b.label) - quarterKey(a.label))
    .map((p) => ({
      id: p.notionPageId,
      ...siteProjectName(p),
      headline: p.headline.join(" "),
      thumbnailUrl: p.thumbnailUrl,
      blocks: p.blocks,
      hidden: hidden.includes(p.notionPageId),
    }));
}

// 지금 편집 중인 숨김 설정으로 보일 목록을 고른다. 편집 미리보기가 저장 전에도 맞게 보이도록.
export function visibleLists(content: SiteContent, lists: SiteLists): SiteLists {
  return {
    leaders: lists.leaders,
    recent: lists.recent,
    internal: lists.internal,
    projects: lists.projects.filter((p) => !content.projects.hidden.includes(p.id)),
    people: lists.people.filter((p) => !content.members.hidden.includes(p.id)),
  };
}

// 필드 순서를 무시한 JSON. 초안은 DB(jsonb)가 키 순서를 바꿔 저장하고, 공개본은 처음엔 JSON 파일에서 읽어서
// 그냥 JSON.stringify로 비교하면 내용이 같아도 전부 '수정'으로 보인다.
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]))
      : v;

// 초안과 지금 공개된 것의 차이를 사람이 읽을 줄로(/pr/publish).
export function describeChanges(
  draft: { content: SiteContent; publicProjects: PublicProject[] },
  live: { content: SiteContent; publicProjects: PublicProject[] },
): string[] {
  const lines: string[] = [];
  for (const { page, label } of SITE_PAGES) {
    const a = draft.content.pages[page] ?? {};
    const b = live.content.pages[page] ?? {};
    const changed = new Set([...Object.keys(a), ...Object.keys(b)].filter((id) => a[id] !== b[id])).size;
    if (changed) lines.push(`${label}: 블록 ${changed}개 수정`);
  }
  const sameList = (x: string[], y: string[]) => x.length === y.length && x.every((id) => y.includes(id));
  if (!sameList(draft.content.projects.hidden, live.content.projects.hidden)) lines.push("프로젝트 숨김 목록 변경");
  if (!sameList(draft.content.members.hidden, live.content.members.hidden)) lines.push("멤버 숨김 목록 변경");
  if (draft.content.term?.cohort !== live.content.term?.cohort)
    lines.push(`운영 기수 ${live.content.term?.cohort ?? "자동"} → ${draft.content.term?.cohort ?? "자동"}`);
  // 공지·FAQ·내려받기 파일: 글 단위로 센다.
  const boardChanges = (kind: string, a: { id: string; title?: string; question?: string }[], b: typeof a) => {
    const old = new Map(b.map((x) => [x.id, x]));
    const ids = new Set(a.map((x) => x.id));
    const name = (x: (typeof a)[number]) => x.title ?? x.question ?? x.id;
    for (const x of a)
      if (!old.has(x.id)) lines.push(`${kind} 추가: ${name(x)}`);
      else if (!same(old.get(x.id), x)) lines.push(`${kind} 수정: ${name(x)}`);
    for (const x of b) if (!ids.has(x.id)) lines.push(`${kind} 삭제: ${name(x)}`);
  };
  boardChanges("공지", draft.content.boards?.announcements ?? [], live.content.boards?.announcements ?? []);
  boardChanges("FAQ", draft.content.boards?.faq ?? [], live.content.boards?.faq ?? []);
  const faqOrder = (c: SiteContent) => (c.boards?.faq ?? []).map((f) => f.id).join();
  if (faqOrder(draft.content) !== faqOrder(live.content) && lines.every((l) => !l.startsWith("FAQ"))) lines.push("FAQ 순서 변경");
  if (!same(draft.content.files ?? {}, live.content.files ?? {})) lines.push("내려받기 파일 변경");
  const byId = (records: PublicProject[]) => new Map(records.map((r) => [r.notionPageId.replace(/-/g, ""), r]));
  const before = byId(live.publicProjects);
  const after = byId(draft.publicProjects);
  for (const [id, record] of after) {
    const old = before.get(id);
    if (!old) lines.push(`공개 소개 추가: ${record.label}`);
    else if (!same(old, record)) lines.push(`공개 소개 수정: ${record.label}`);
  }
  for (const [id, record] of before) if (!after.has(id)) lines.push(`공개 소개 삭제: ${record.label}`);
  return lines;
}

/** 한 줄 날짜·시각 "2026.10.29 11:31"(24시간제). 관리자 표·기록 줄에서 쓰는 모양. */
export { formatStamp as stamp } from "@/lib/date";
