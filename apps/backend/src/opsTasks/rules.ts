// 팀 홈 할 일의 규칙(순수 함수, 테스트 대상). DB 읽기·쓰기는 tasks.ts.

/** 팀 홈마다 보는 노션 "담당부서" 값. EDU는 HR 홈에 합쳤다. */
export const HOME_TEAMS = { DH: ["DH"], HR: ["HR", "EDU"], PR: ["PR"] } as const;
export type HomeTeam = keyof typeof HOME_TEAMS;
export const isHomeTeam = (v: unknown): v is HomeTeam => typeof v === "string" && v in HOME_TEAMS;

/** 팀 홈에 들어올 수 있는 직책(관리자는 모두). 프론트 roleNav.ts TEAM_APPS와 같다. */
export const HOME_ROLES: Record<HomeTeam, readonly string[]> = {
  DH: ["external_lead", "external_member", "president", "vice_president"],
  HR: ["hr_lead", "hr_member", "edu_lead", "edu_member", "president", "vice_president"],
  PR: ["pr_lead", "pr_member", "president", "vice_president"],
};
export const canUseHome = (role: string, opsRoles: readonly string[], team: HomeTeam) =>
  role === "admin" || opsRoles.some((r) => HOME_ROLES[team].includes(r));

/** 팀원 명단에 넣는 직책(팀장 먼저). */
export const TEAM_ROLES: Record<HomeTeam, { lead: readonly string[]; member: readonly string[] }> = {
  DH: { lead: ["external_lead"], member: ["external_member"] },
  HR: { lead: ["hr_lead", "edu_lead"], member: ["hr_member", "edu_member"] },
  PR: { lead: ["pr_lead"], member: ["pr_member"] },
};

/** 누구에게나 보이는 것: 운영진 회의. */
export const ALL_TEAMS_TAG = "운영진";

const KST = 9 * 3_600_000;
const DAY = 86_400_000;

/** KST 날짜(YYYY-MM-DD)의 자정을 UTC 시각으로. */
export const kstMidnight = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - KST);
/** 시각의 KST 날짜(YYYY-MM-DD). */
export const kstDate = (at: Date) => new Date(+at + KST).toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => kstDate(new Date(+kstMidnight(date) + days * DAY));

/** 노션 날짜 값 → 저장 값. "2026-10-17"은 하루 종일, "2026-08-11T15:00:00.000+09:00"은 시각. */
export function fromNotionDate(d: { start: string; end: string | null } | null) {
  if (!d) return { startsAt: null, endsAt: null, allDay: true };
  const allDay = d.start.length === 10;
  const at = (s: string) => (s.length === 10 ? kstMidnight(s) : new Date(s));
  return { startsAt: at(d.start), endsAt: d.end ? at(d.end) : null, allDay };
}

/** 같은 시기 작년: 오늘 기준 1년 전 3일 전 ~ 3주 뒤. */
export function lastYearWindow(today: string) {
  const base = addDays(today, -365);
  return { from: kstMidnight(addDays(base, -3)), to: kstMidnight(addDays(base, 21)) };
}

/** 작년 할 일을 올해로: 날짜는 1년 뒤(같은 요일 맞추려 364일), 제목의 기수 숫자는 하나씩 올린다("19-20기 MT" → "20-21기 MT"). */
export function carryOver(title: string) {
  return title.replace(/(\d{1,2})(?=(?:-\d{1,2})?기)|(?<=\d{1,2}-)(\d{1,2})(?=기)/g, (n) => String(Number(n) + 1));
}
export const CARRY_DAYS = 364;
