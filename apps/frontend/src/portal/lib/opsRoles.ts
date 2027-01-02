import type { AdminMember, OpsRole, OpsRoleAssignment, UnregisteredPerson } from "./api";

// 운영팀 직책의 표시·정렬 순서(임원 → 팀장 → 팀원). 백엔드 src/portal/lib/opsRoles.ts의 OPS_ROLES와 같다.
export const OPS_ROLE_ORDER: OpsRole[] = [
  "president",
  "vice_president",
  "treasurer",
  "external_lead",
  "hr_lead",
  "pr_lead",
  "edu_lead",
  "external_member",
  "hr_member",
  "pr_member",
  "edu_member",
];

const rankOf = (roles: readonly OpsRoleAssignment[]) =>
  Math.min(OPS_ROLE_ORDER.length, ...roles.map((r) => OPS_ROLE_ORDER.indexOf(r.opsRole)));

// 운영팀 칸 정렬: 가장 높은 직책 순(회장이 맨 앞), 직책·팀이 없으면 맨 뒤. 같은 직책끼리는 최근 기수부터.
export function compareByOpsRank(
  a: { opsRoles: readonly OpsRoleAssignment[]; cohort: string | null },
  b: { opsRoles: readonly OpsRoleAssignment[]; cohort: string | null },
) {
  return rankOf(a.opsRoles) - rankOf(b.opsRoles) || (Number(b.cohort) || 0) - (Number(a.cohort) || 0);
}

// 홈페이지(ghsnu.com MEMBERS, 백엔드 src/pr/site.ts의 POSITION_ORDER)와 같은 임원 순서.
// 거기선 교육팀장이 PR팀장보다 앞이라 OPS_ROLE_ORDER와 다르다. 팀원만 있으면 그 다음, 아무것도 없으면 맨 뒤.
const SITE_OFFICE_ORDER: OpsRole[] = [
  "president",
  "vice_president",
  "treasurer",
  "external_lead",
  "hr_lead",
  "edu_lead",
  "pr_lead",
];
const siteRankOf = (roles: readonly OpsRoleAssignment[]) => {
  if (roles.length === 0) return SITE_OFFICE_ORDER.length + 1;
  const office = roles.map((r) => SITE_OFFICE_ORDER.indexOf(r.opsRole)).filter((i) => i >= 0);
  return office.length ? Math.min(...office) : SITE_OFFICE_ORDER.length;
};

// 회원 관리 표의 기본 순서(칸 정렬을 고르지 않았을 때): 최근 기수부터(기수 없으면 맨 뒤),
// 같은 기수 안에선 홈페이지처럼 임원 순 → 팀원 → 나머지, 그다음 이름(가나다).
export function compareMembersDefault(
  a: { displayName: string; opsRoles: readonly OpsRoleAssignment[]; cohort: string | null },
  b: { displayName: string; opsRoles: readonly OpsRoleAssignment[]; cohort: string | null },
) {
  return (
    (Number(b.cohort) || -1) - (Number(a.cohort) || -1) ||
    siteRankOf(a.opsRoles) - siteRankOf(b.opsRoles) ||
    a.displayName.localeCompare(b.displayName, "ko")
  );
}

// 표에 보이고 거르는 직책. acting은 지금 권한, 그 밖의 사람은 노션 직책·소속팀 이력(직책의 기수는 그 사람의 기수).
export function shownRoles(m: Pick<AdminMember, "role" | "opsRoles" | "pastRoles" | "cohort">): OpsRoleAssignment[] {
  if (m.role === "acting") return m.opsRoles;
  return (m.pastRoles ?? []).map((opsRole) => ({ opsRole, cohort: opsRole.endsWith("_member") ? null : Number(m.cohort) || null }));
}

/** 가입하지 않은 사람을 회원 표의 한 줄로. 고르거나 고칠 수 없다(locked). */
export const unregisteredRow = (p: UnregisteredPerson): AdminMember => ({
  ...p, id: `person:${p.personId}`, email: "", role: "alumni", opsRoles: [], active: true, createdAt: "", lastLoginAt: null, locked: true, unregistered: true,
});

// 편집기에서 고른 값을 저장된 모양으로 — 서버 응답이 오기 전에 표에 바로 보여주려고(낙관적 갱신).
// 직책의 기수는 그 사람의 기수다(서버와 같은 규칙).
export function opsRolesFromDraft(
  draft: { office: OpsRole | undefined; teams: OpsRole[] },
  cohort: string | null,
): OpsRoleAssignment[] {
  const roles: OpsRoleAssignment[] = [
    ...(draft.office ? [{ opsRole: draft.office, cohort: Number(cohort) || null }] : []),
    ...draft.teams.map((opsRole) => ({ opsRole, cohort: null })),
  ];
  return roles.sort((a, b) => OPS_ROLE_ORDER.indexOf(a.opsRole) - OPS_ROLE_ORDER.indexOf(b.opsRole));
}
