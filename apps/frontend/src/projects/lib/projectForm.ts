// 프로젝트 만들기 폼(프로젝트 탭 "프로젝트 만들기"와 기업 관리 "협업 추가"가 같이 쓴다)의 값·검사·본문,
// 그리고 사람·분류 고르기 칩 입력의 검색 규칙. 화면 없이 테스트할 수 있는 부분만 둔다.
import { quarterChoices } from "./quarters";

// --- 검색(한글 초성·조합 중인 글자 포함) ---

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const CHOSEONG = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";

const isSyllable = (c: string) => c.charCodeAt(0) >= HANGUL_START && c.charCodeAt(0) <= HANGUL_END;
const choseongOf = (c: string) => (isSyllable(c) ? CHOSEONG[Math.floor((c.charCodeAt(0) - HANGUL_START) / 588)] : c);
// 받침을 뺀 글자("준" → "주"). 입력 중인 마지막 글자가 아직 받침 전일 때 맞추려고.
const withoutFinal = (c: string) =>
  isSyllable(c) ? String.fromCharCode(c.charCodeAt(0) - ((c.charCodeAt(0) - HANGUL_START) % 28)) : c;

const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, "");

// q의 한 글자 c가 대상 글자 d와 맞는지. 초성만 친 글자(ㄱ)는 초성으로, 마지막 글자는 받침 전 모양으로도 맞춘다.
function charMatches(c: string, d: string, last: boolean): boolean {
  if (c === d) return true;
  if (CHOSEONG.includes(c)) return choseongOf(d) === c;
  return last && isSyllable(c) && withoutFinal(c) === c && withoutFinal(d) === c;
}

const JONGSEONG = "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ";

// 입력 중인 마지막 글자의 받침이 다음 글자의 초성일 수 있다("김줗" → "김주ㅎ").
function splitFinal(c: string): string[] | null {
  if (!isSyllable(c)) return null;
  const final = JONGSEONG[((c.charCodeAt(0) - HANGUL_START) % 28) - 1];
  return final && CHOSEONG.includes(final) ? [withoutFinal(c), final] : null;
}

/** "김주형"에 "김주", "ㄱㅈㅎ", "김ㅈ", "김줗"(입력 중)… 이 맞는다. 대소문자·공백은 무시. */
export function matchesQuery(text: string, query: string): boolean {
  const t = [...normalize(text)];
  const q = [...normalize(query)];
  if (!q.length) return true;
  const split = splitFinal(q[q.length - 1] as string);
  const queries = split ? [q, [...q.slice(0, -1), ...split]] : [q];
  return queries.some((query) => {
    for (let start = 0; start + query.length <= t.length; start++) {
      if (query.every((c, i) => charMatches(c, t[start + i] as string, i === query.length - 1))) return true;
    }
    return false;
  });
}

/** 얼마나 딱 맞는지(작을수록 위): 같음 0, 앞부분 일치 1, 중간 일치 2, 초성·받침 전 일치 3, 안 맞음 -1. */
export function queryRank(text: string, query: string): number {
  const t = normalize(text);
  const q = normalize(query);
  if (!matchesQuery(text, query)) return -1;
  return t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : 3;
}

/** 검색어에 맞는 것만, 더 딱 맞는 것부터. 같은 정도면 받은 순서 그대로("김민주"를 치면 김민주가 김민준보다 위). */
export function rankByQuery<T>(items: T[], textsOf: (item: T) => string[], query: string): T[] {
  if (!normalize(query)) return items;
  return items
    .map((item) => ({ item, rank: Math.min(...textsOf(item).map((t) => queryRank(t, query)).map((r) => (r < 0 ? Infinity : r))) }))
    .filter((r) => r.rank !== Infinity)
    .sort((a, b) => a.rank - b.rank)
    .map((r) => r.item);
}

export interface PickerOption {
  value: string;
  label: string;
  /** 이름 옆 작은 글씨(기수 등). 검색에도 쓴다. */
  hint?: string;
  keywords?: string[];
}

/** 고르지 않은 것 중 검색어에 맞는 것, 더 딱 맞는 것부터. 같은 정도면 받은 순서(사람은 최근 기수 먼저로 넘긴다). */
export function filterOptions<T extends PickerOption>(options: T[], query: string, selected: string[]): T[] {
  const chosen = new Set(selected);
  return rankByQuery(
    options.filter((o) => !chosen.has(o.value)),
    (o) => [o.label, o.hint ?? "", ...(o.keywords ?? [])],
    query,
  );
}

/** 사람 목록: 최근 기수(활동 중인 운영진)가 먼저, 같은 기수는 이름순. */
export function sortPeople<T extends { name: string; cohort: number }>(people: T[]): T[] {
  return [...people].sort((a, b) => b.cohort - a.cohort || a.name.localeCompare(b.name, "ko"));
}

// --- 만들기 폼 ---

export type ProjectStatus = "won" | "in_progress" | "completed" | "cancelled";

export const NEW_COMPANY = "new:";

export interface ProjectFormValues {
  /** 기존 기업 id 또는 "new:기업명". 비면 아직 안 고름. */
  company: string;
  companyDescription: string;
  /** 기업 영문명. Slack 그룹 이름과 백서·공개 소개에 쓴다. */
  nameEn: string;
  /** quarterChoices의 value("2026-4") */
  quarter: string;
  side: boolean;
  pageName: string;
  /** 한줄설명 = dh.past_projects.title = Notion "한줄설명" */
  title: string;
  industry: string[];
  /** 고른 기업에 이미 있는 산업 분류(칸의 기본값). 여기서 뺀 것만 기업에서 지운다. */
  companyIndustry: string[];
  technology: string[];
  pmIds: string[];
  memberIds: string[];
  summary: string;
  resultUrl: string;
  sourceOutreachId?: string;
  expectedSourceOutreachVersion?: number;
}

export function emptyProjectForm(company = "", quarter = quarterChoices()[1]?.value ?? ""): ProjectFormValues {
  return {
    company,
    companyDescription: "",
    nameEn: "",
    quarter,
    side: false,
    pageName: "",
    title: "",
    industry: [],
    companyIndustry: [],
    technology: [],
    pmIds: [],
    memberIds: [],
    summary: "",
    resultUrl: "",
  };
}

/** "2026-4" → 연·분기. 형식이 다르면 null. */
export function parseQuarterValue(value: string): { year: number; quarter: number } | null {
  const match = value.match(/^(\d{4})-([1-4])$/);
  return match ? { year: Number(match[1]), quarter: Number(match[2]) } : null;
}

/** 서버(createProjectBody.nameEn)와 같은 규칙: 영문 글자나 숫자가 있고 한글이 없다. */
export const isEnglishName = (text: string) => /[A-Za-z0-9]/.test(text) && /^[\x20-\x7e]+$/.test(text.trim());

/** 비었거나 틀린 칸(필드 이름·화면 이름). 비면 보낼 수 있다. */
export function projectFormProblems(values: ProjectFormValues): { field: keyof ProjectFormValues; label: string }[] {
  const newName = values.company.startsWith(NEW_COMPANY) ? values.company.slice(NEW_COMPANY.length).trim() : null;
  return [
    ...(!values.company || newName === "" ? [{ field: "company" as const, label: "기업" }] : []),
    ...(!isEnglishName(values.nameEn) ? [{ field: "nameEn" as const, label: "기업 영문명" }] : []),
    ...(!parseQuarterValue(values.quarter) ? [{ field: "quarter" as const, label: "분기" }] : []),
    ...(!values.title.trim() ? [{ field: "title" as const, label: "한줄설명" }] : []),
    ...(values.resultUrl.trim() && !/^https?:\/\/\S+$/i.test(values.resultUrl.trim())
      ? [{ field: "resultUrl" as const, label: "결과 자료 링크(http로 시작)" }]
      : []),
  ];
}

/** 서버 createProjectBody(apps/backend/src/dh/lib/projects.ts)와 같은 모양. 두 화면이 이것 하나를 보낸다. */
export interface CreateProjectPayload {
  company: { id: string } | { name: string; description?: string };
  nameEn: string;
  pageName?: string;
  title: string;
  year: number;
  quarter: number;
  side: boolean;
  status: ProjectStatus;
  summary?: string;
  resultUrl?: string;
  technology: string[];
  industry: string[];
  industryRemoved?: string[];
  /** 썸네일(uploadProjectImage가 준 id). 백서 맨 앞 이미지가 된다. */
  imageId?: string;
  pmIds: string[];
  memberIds: string[];
  sourceOutreachId?: string;
  expectedSourceOutreachVersion?: number;
}

/** 검사를 통과한 값만 넘긴다(projectFormProblems가 비어 있을 때). */
export function toCreateProjectPayload(values: ProjectFormValues): CreateProjectPayload {
  const quarter = parseQuarterValue(values.quarter);
  if (!quarter) throw new Error("분기를 고르세요.");
  const trimmed = (s: string) => s.trim() || undefined;
  const industryRemoved = values.companyIndustry.filter((name) => !values.industry.includes(name));
  const description = trimmed(values.companyDescription);
  return {
    company: values.company.startsWith(NEW_COMPANY)
      ? { name: values.company.slice(NEW_COMPANY.length).trim(), ...(description ? { description } : {}) }
      : { id: values.company },
    nameEn: values.nameEn.trim(),
    pageName: trimmed(values.pageName),
    title: values.title.trim(),
    ...quarter,
    side: values.side,
    // 노션에 없는 앱 안의 값이라 폼에서 묻지 않는다. 바꾸는 곳은 기업 관리의 프로젝트 고치기.
    status: "in_progress",
    summary: trimmed(values.summary),
    resultUrl: trimmed(values.resultUrl),
    technology: values.technology,
    industry: values.industry,
    ...(industryRemoved.length ? { industryRemoved } : {}),
    pmIds: values.pmIds,
    memberIds: values.memberIds,
    ...(values.sourceOutreachId
      ? { sourceOutreachId: values.sourceOutreachId, expectedSourceOutreachVersion: values.expectedSourceOutreachVersion }
      : {}),
  };
}

/** Notion 제목 기본값 "기업 (26.4Q)" / Side면 "(26.4Q-S)". 서버 projectPageName과 같은 규칙. */
export function autoPageName(companyName: string | undefined, quarterValue: string, side: boolean): string {
  const quarter = parseQuarterValue(quarterValue);
  if (!companyName || !quarter) return "기업 (26.4Q)";
  return `${companyName} (${String(quarter.year % 100).padStart(2, "0")}.${quarter.quarter}Q${side ? "-S" : ""})`;
}
