// 로그인한 사람의 권한(role)에 따라 이동할 수 있는 화면 목록을 정의한다.
//
// 이 목록은 두 군데서 그대로 재사용된다 — ①로그인 직후 "어디로 갈지 고르는"
// index 화면(apps/frontend/src/portal), ②각 화면 안에서 "다른 화면으로 갈아타는" side
// pane(SidePane.tsx). "이 role이 갈 수 있는 곳이 어디냐"는 같은 질문이라서
// 답도 한 곳(이 파일)에만 있어야 두 화면이 서로 어긋나지 않는다.
// 결정 배경: ARCHITECTURE_PORTAL.md §2, §3.1

/** core.members.role과 값이 같다(@dhbot/auth의 AuthRole 참고). */
export type Role = "admin" | "acting" | "alumni";

/** admin.ghsnu.com 아래에서 role별로 오갈 수 있는 화면. */
export type AppKey =
  | "admin"
  | "dh"
  | "dhSales"
  | "dhCompanies"
  | "dhExcluded"
  | "dhSettings"
  | "hr"
  | "quest"
  | "projects"
  | "nut"
  | "nutBudget"
  | "nutTax"
  | "attendance"
  | "site"
  | "siteView"
  | "sitePublish"
  | "siteStaging"
  | "approvals"
  | "slack";

/**
 * 각 화면의 경로. 전부 apps/frontend 한 앱의 라우트다.
 */
export const isExternalPath = (path: string) => /^https?:\/\//.test(path);

export const APP_PATH: Record<AppKey, string> = {
  admin: "/admin",
  dh: "/dh",
  dhSales: "/dh?view=sales",
  dhCompanies: "/dh?view=contact-history",
  dhExcluded: "/dh?view=auto-excluded",
  dhSettings: "/dh?view=settings",
  hr: "/hr",
  quest: "/hr/quests",
  projects: "/projects",
  nut: "/nut",
  nutBudget: "/nut/budget",
  nutTax: "/nut/tax",
  attendance: "/attendance",
  site: "/pr",
  siteView: "https://ghsnu.com", // 공개 홈페이지. 새 창으로 연다(isExternalPath).
  sitePublish: "/pr/publish",
  siteStaging: "/pr/staging",
  approvals: "/pr/approvals",
  slack: "/slack",
};

export const APP_LABEL: Record<AppKey, string> = {
  admin: "관리자",
  dh: "신규 기업 발굴",
  dhSales: "수주 관리",
  dhCompanies: "기업 관리",
  dhExcluded: "자동 제외된 기업",
  dhSettings: "대협 설정",
  hr: "그핵드인",
  quest: "퀘스트",
  projects: "프로젝트",
  nut: "재무 현황",
  nutBudget: "예산·운영",
  nutTax: "세금",
  attendance: "출석체크",
  site: "홈페이지 편집",
  siteView: "홈페이지",
  sitePublish: "미리보기·공개",
  siteStaging: "스테이징",
  approvals: "승인 요청",
  slack: "슬랙 백업",
};

/**
 * 사이드바에서 화면을 묶는 팀(폴더). 배열 순서가 곧 사이드바 순서이고, reachableApps도 이 순서를 따른다.
 * 묶음 이름과 안의 화면 이름이 같으면(관리자·슬랙 백업) 묶음 이름은 따로 보이지 않는다.
 */
export const APP_GROUPS: ReadonlyArray<{ key: string; label: string; apps: readonly AppKey[] }> = [
  { key: "admin", label: "관리자", apps: ["admin"] },
  { key: "nut", label: "NUT", apps: ["nut", "nutBudget", "nutTax", "attendance"] },
  { key: "partnership", label: "대외협력", apps: ["dhSales", "projects", "dh", "dhCompanies", "dhExcluded", "dhSettings"] },
  { key: "hr", label: "HR", apps: ["hr", "quest"] },
  { key: "pr", label: "PR", apps: ["siteView", "site", "sitePublish", "approvals", "siteStaging"] },
  { key: "slack", label: "슬랙 백업", apps: ["slack"] },
];

/**
 * role별로 갈 수 있는 화면 목록. 배열 순서가 곧 화면(index/side pane)에
 * 나열되는 순서다. NUT·출석체크는 admin·acting 전용이다(백엔드도
 * apps/backend/src/nut/lib/auth.ts에서 alumni를 막는다).
 *
 * 슬랙 백업은 admin·acting에 더해 19기 이후 알럼나이도 쓴다(액팅 때 만든 백업을 졸업 뒤에도 보려고).
 * 기수는 role로 알 수 없어서 백엔드 /me가 slackBackup으로 알려주고, 호출하는 쪽이 넘긴다
 * (판단은 apps/backend/src/slackExport/access.ts 한 곳).
 *
 * 프로젝트(백서)는 모든 role이 간다. alumni는 본인이 참여한 프로젝트만 본문을 보고
 * 나머지는 개요만 본다(판단은 apps/backend/src/hr/lib/whitepapers.ts 한 곳).
 *
 * alumni는 로그인 직후 "고르는 화면" 없이 곧장 /hr로 보낸다(portal Login). 패널은 갈 곳이
 * 둘 이상일 때만 보인다.
 * 그래도 이 함수는 모든 role에 대해 항상 값을 돌려주도록 만들어서(부분함수로
 * 안 만듦), "혹시 빠뜨린 role이 있나" 걱정할 필요가 없게 했다.
 */
const ACTING_APPS: AppKey[] = [
  "nut",
  "nutBudget",
  "nutTax",
  "attendance",
  "dhSales",
  "projects",
  "dh",
  "dhCompanies",
  "dhExcluded",
  "dhSettings",
  "hr",
  "quest",
  "siteView",
  "site",
  "sitePublish",
  "approvals",
  "siteStaging",
  "slack",
];

export function reachableApps(role: Role, { slackBackup = false }: { slackBackup?: boolean } = {}): AppKey[] {
  const allowed: AppKey[] =
    role === "admin"
      ? ["admin", ...ACTING_APPS]
      : role === "acting"
        ? ACTING_APPS
        : slackBackup
          ? ["projects", "hr", "slack"]
          : ["projects", "hr"];
  return allowed;
}

/** reachableApps를 APP_GROUPS로 묶은 것. 갈 수 있는 화면이 없는 묶음은 뺀다. */
export function reachableGroups(role: Role, options: { slackBackup?: boolean } = {}) {
  const apps = reachableApps(role, options);
  return APP_GROUPS.map((group) => ({ ...group, apps: group.apps.filter((app) => apps.includes(app)) })).filter(
    (group) => group.apps.length > 0,
  );
}
