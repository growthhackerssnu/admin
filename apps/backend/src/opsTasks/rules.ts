// 팀 홈 할 일의 규칙(순수 함수, 테스트 대상). DB 읽기·쓰기는 tasks.ts.

/** 팀 홈마다 보는 노션 "담당부서" 값. EDU는 HR 홈에, 회장단은 NUT 홈에 합쳤다(운영진 회의는 회의록에 넣지 않고 앞으로 2주에만). */
export const HOME_TEAMS = { DH: ["DH"], HR: ["HR", "EDU"], PR: ["PR"], NUT: ["NUT", "회장단"] } as const;
export type HomeTeam = keyof typeof HOME_TEAMS;
export const isHomeTeam = (v: unknown): v is HomeTeam => typeof v === "string" && v in HOME_TEAMS;

/** 팀 홈에 들어올 수 있는 직책(관리자는 모두). 프론트 roleNav.ts TEAM_APPS와 같다. */
export const HOME_ROLES: Record<HomeTeam, readonly string[]> = {
  DH: ["external_lead", "external_member", "president", "vice_president"],
  HR: ["hr_lead", "hr_member", "edu_lead", "edu_member", "president", "vice_president"],
  PR: ["pr_lead", "pr_member", "president", "vice_president"],
  NUT: ["president", "vice_president", "treasurer"],
};
export const canUseHome = (role: string, opsRoles: readonly string[], team: HomeTeam) =>
  role === "admin" || opsRoles.some((r) => HOME_ROLES[team].includes(r));

/** 팀원 명단에 넣는 직책과 이름표(위에 있을수록 먼저). 이름표가 null이면 팀원. */
export const TEAM_ROLES: Record<HomeTeam, [string, string | null][]> = {
  DH: [["external_lead", "팀장"], ["external_member", null]],
  HR: [["hr_lead", "팀장"], ["edu_lead", "에듀 팀장"], ["hr_member", null], ["edu_member", "에듀"]],
  PR: [["pr_lead", "팀장"], ["pr_member", null]],
  NUT: [["treasurer", "총무"], ["president", "회장"], ["vice_president", "부회장"]], // 총무 = NUT 팀장
};

/** 담당자 고르기에서 "@gh"처럼 치면 한 번에 넣는 묶음. gh는 지금 액팅 전체. */
export const ASSIGN_GROUPS: Record<string, { label: string; roles: readonly string[] | "acting" }> = {
  gh: { label: "액팅 전체", roles: "acting" },
  dh: { label: "대외협력팀", roles: ["external_lead", "external_member"] },
  hr: { label: "HR팀(에듀 포함)", roles: ["hr_lead", "hr_member", "edu_lead", "edu_member"] },
  edu: { label: "에듀팀", roles: ["edu_lead", "edu_member"] },
  pr: { label: "PR팀", roles: ["pr_lead", "pr_member"] },
  nut: { label: "회장단·총무", roles: ["president", "vice_president", "treasurer"] },
};
export function groupsOf(role: string, opsRoles: readonly string[]) {
  return Object.entries(ASSIGN_GROUPS)
    .filter(([, g]) => (g.roles === "acting" ? role === "acting" : opsRoles.some((r) => g.roles.includes(r))))
    .map(([key]) => key);
}

/** 노션 Guides "책임자" → 팀 홈. */
export const GUIDE_OWNER_TEAM: Record<string, HomeTeam> = {
  대외협력팀장: "DH",
  HR팀장: "HR",
  교육팀장: "HR",
  PR팀장: "PR",
  회장: "NUT",
  부회장: "NUT",
  총무: "NUT",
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

/** 지난 기수 이맘때: 지난 해들 중 오늘(월·일) 1주 전 ~ 6주 뒤에 해당하는 날인지. 연말·연초를 넘는 창도 맞춘다. */
export function inSeason(day: string, today: string) {
  const year = Number(today.slice(0, 4));
  const from = addDays(today, -7);
  const to = addDays(today, 42);
  const dayYear = Number(day.slice(0, 4));
  if (day >= from) return false;
  // 몇 해 뒤로 옮기면 창에 들어오는지(창이 해를 넘으면 한 해 더 옮겨 본다). 옮긴 햇수를 돌려준다.
  for (const shift of [year - dayYear, year - dayYear + 1]) {
    if (shift <= 0) continue;
    const moved = `${Number(day.slice(0, 4)) + shift}${day.slice(4)}`;
    if (moved >= from && moved <= to) return shift;
  }
  return false;
}

/** 지난 기수 할 일을 올해로: 제목의 기수 숫자를 하나씩 올린다("19-20기 MT" → "20-21기 MT"). */
export function carryOver(title: string) {
  return title
    .replace(/^\[\d{6}\]\s*/, "") // 회의록 제목 앞 날짜 "[251228] "
.replace(/(\d{1,2})(?=(?:-\d{1,2})?기)|(?<=\d{1,2}-)(\d{1,2})(?=기)/g, (n) => String(Number(n) + 1));
}
