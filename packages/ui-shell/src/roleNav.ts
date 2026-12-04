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
  | "mypage"
  | "dhHome"
  | "hrHome"
  | "prHome"
  | "nutHome"
  | "admin"
  | "dh"
  | "dhSales"
  | "dhExcluded"
  | "dhSettings"
  | "hr"
  | "quest"
  | "recruit"
  | "projects"
  | "nut"
  | "nutBudget"
  | "nutTax"
  | "attendance"
  | "site"
  | "siteView"
  | "sitePublish"
  | "approvals"
  | "slack";

/**
 * 각 화면의 경로. 전부 apps/frontend 한 앱의 라우트다.
 */
export const isExternalPath = (path: string) => /^https?:\/\//.test(path);

// 섹션 뿌리(/hr, /nut, /pr, /admin, /slack)만 치는 주소는 두지 않는다 — 화면마다 /섹션/화면 경로를 갖는다.
// 예전 주소는 main.tsx가 새 주소로 옮긴다.
export const APP_PATH: Record<AppKey, string> = {
  mypage: "/mypage",
  admin: "/admin/members",
  // 팀 홈: 그 팀의 내 일정·할 일(apps/frontend/src/team-home).
  dhHome: "/dh/home",
  hrHome: "/hr/home",
  prHome: "/pr/home",
  nutHome: "/nut/home",
  // 대외협력은 /dh 아래(apps/frontend/src/dh/dhRoutes.ts).
  dh: "/dh/discovery",
  dhSales: "/dh/sales",
  dhExcluded: "/dh/settings?section=excluded", // 대협 설정의 탭
  dhSettings: "/dh/settings",
  hr: "/hr/directory",
  quest: "/hr/quests",
  recruit: "/hr/recruit",
  projects: "/dh/projects",
  nut: "/nut/overview",
  nutBudget: "/nut/budget",
  nutTax: "/nut/tax",
  attendance: "/nut/attendance",
  site: "/pr/edit",
  siteView: "https://ghsnu.com", // 공개 홈페이지. 새 창으로 연다(isExternalPath).
  sitePublish: "/pr/publish",
  approvals: "/pr/publish?tab=profiles",
  slack: "/slack/backup",
};

export const APP_LABEL: Record<AppKey, string> = {
  mypage: "마이페이지",
  admin: "관리자",
  dhHome: "홈",
  hrHome: "홈",
  prHome: "홈",
  nutHome: "홈",
  dh: "신규 기업 발굴",
  dhSales: "수주 관리",
  dhExcluded: "자동 제외된 기업",
  dhSettings: "대협 설정",
  hr: "그핵드인",
  quest: "리크루팅 퀘스트",
  recruit: "지원자 검토",
  projects: "프로젝트",
  nut: "학회비 사용 내역",
  nutBudget: "예산",
  nutTax: "세금",
  attendance: "출석체크",
  site: "홈페이지 편집",
  siteView: "홈페이지",
  sitePublish: "페이지 변경 승인",
  approvals: "페이지 변경 승인", // 승인 요청은 미리보기·공개 화면의 탭이 됐다(/pr/approvals → /pr/publish).
  slack: "슬랙 백업",
};

/**
 * 사이드바에서 화면을 묶는 팀(폴더). 배열 순서가 곧 사이드바 순서이고, reachableApps도 이 순서를 따른다.
 * 묶음 이름과 안의 화면 이름이 같으면(관리자·슬랙 백업) 묶음 이름은 따로 보이지 않는다.
 */
export const APP_GROUPS: ReadonlyArray<{ key: string; label: string; apps: readonly AppKey[] }> = [
  // 맨 위는 "내 자리": 관리자에겐 관리자 화면, 다른 사람에겐 마이페이지(reachableApps가 하나만 넣는다).
  { key: "mypage", label: "마이페이지", apps: ["mypage"] },
  { key: "admin", label: "관리자", apps: ["admin"] },
  { key: "nut", label: "NUT", apps: ["nutHome", "nut", "nutBudget", "nutTax", "attendance"] },
  // 자동 제외된 기업은 대협 설정 안으로 옮겼다(사이드바에는 없다).
  { key: "partnership", label: "DH", apps: ["dhHome", "projects", "dhSales", "dh", "dhSettings"] },
  { key: "hr", label: "HR", apps: ["hrHome", "hr", "quest", "recruit"] },
  { key: "pr", label: "PR", apps: ["prHome", "siteView", "site", "sitePublish"] },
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
  "nutHome",
  "nut",
  "nutBudget",
  "nutTax",
  "attendance",
  "dhHome",
  "projects",
  "dhSales",
  "dh",
  "dhExcluded",
  "dhSettings",
  "hrHome",
  "hr",
  "quest",
  "recruit",
  "prHome",
  "siteView",
  "site",
  "sitePublish",
  "approvals",
  "slack",
];

/** 운영팀 직책(core.member_ops_roles.ops_role). 백엔드 portal/lib/opsRoles.ts와 같다. */
export type OpsRole =
  | "president"
  | "vice_president"
  | "treasurer"
  | "external_lead"
  | "hr_lead"
  | "pr_lead"
  | "edu_lead"
  | "external_member"
  | "hr_member"
  | "pr_member"
  | "edu_member";

/**
 * 팀 화면: 그 팀 직책이 있는 acting(과 admin)만 사이드바에 보이고 들어갈 수 있다. 데이터는 백엔드가 같은 규칙으로 막는다
 * (대협: dh/lib/humanReview/access.ts requireExternalReader, PR: pr/site.ts siteEditAccess·hr/lib/auth.ts requireReviewer).
 */
export const TEAM_APPS: Partial<Record<AppKey, readonly OpsRole[]>> = {
  // 팀 홈은 그 팀 사람과 회장·부회장만. 에듀팀은 HR 홈을 같이 쓴다.
  dhHome: ["external_lead", "external_member", "president", "vice_president"],
  hrHome: ["hr_lead", "hr_member", "edu_lead", "edu_member", "president", "vice_president"],
  prHome: ["pr_lead", "pr_member", "president", "vice_president"],
  // NUT 홈은 회장단(회장·부회장)과 총무.
  nutHome: ["president", "vice_president", "treasurer"],
  dhSales: ["external_lead", "external_member"],
  dh: ["external_lead", "external_member"],
  dhExcluded: ["external_lead", "external_member"],
  // 대협 설정은 고칠 수 있는 사람(관리자·대외협력 팀장)에게만 보인다. 팀원에게는 탭 자체를 숨긴다.
  dhSettings: ["external_lead"],
  site: ["pr_lead", "pr_member"],
  sitePublish: ["pr_lead", "pr_member"],
  approvals: ["pr_lead", "pr_member"],
  // NUT 세금은 회장단(회장·부회장)과 총무만.
  nutTax: ["president", "vice_president", "treasurer"],
};

/** 팀 화면을 누가 쓰는지(권한 없음 안내 문구). */
export function appAudience(app: AppKey): string {
  const roles = TEAM_APPS[app];
  if (!roles) return app === "admin" ? "관리자·회장단" : "활동 중인 학회원";
  if (roles.includes("treasurer")) return "회장단·총무";
  return roles[0]!.startsWith("external") ? "대외협력팀" : roles[0]!.startsWith("pr") ? "PR팀" : "HR팀";
}

/**
 * 어느 팀 직책도 없는 acting은 에듀세션 준회원뿐이다. NUT에서는 출석체크만, HR에서는 그핵드인만 쓴다.
 */
const NO_TEAM_HIDDEN: readonly AppKey[] = ["nut", "nutBudget", "quest", "recruit"];

export function reachableApps(
  role: Role,
  { slackBackup = false, opsRoles = [] }: { slackBackup?: boolean; opsRoles?: readonly string[] } = {},
): AppKey[] {
  const allowed: AppKey[] =
    role === "admin"
      ? ["admin", ...ACTING_APPS]
      : role === "acting"
        ? [
            "mypage",
            // 회장·부회장은 마이페이지 아래 관리자 화면(회원 관리·API 키·비용)도 쓴다.
            ...(opsRoles.some((r) => r === "president" || r === "vice_president") ? (["admin"] as AppKey[]) : []),
            ...ACTING_APPS.filter(
              (app) =>
                (!TEAM_APPS[app] || TEAM_APPS[app]!.some((r) => opsRoles.includes(r))) &&
                (opsRoles.length > 0 || !NO_TEAM_HIDDEN.includes(app)),
            ),
          ]
        : slackBackup
          ? ["mypage", "projects", "hr", "slack"]
          : ["mypage", "projects", "hr"];
  return allowed;
}

/** reachableApps를 APP_GROUPS로 묶은 것. 갈 수 있는 화면이 없는 묶음은 뺀다. */
export function reachableGroups(role: Role, options: { slackBackup?: boolean; opsRoles?: readonly string[] } = {}) {
  const apps = reachableApps(role, options);
  return APP_GROUPS.map((group) => ({ ...group, apps: group.apps.filter((app) => apps.includes(app)) })).filter(
    (group) => group.apps.length > 0,
  );
}
