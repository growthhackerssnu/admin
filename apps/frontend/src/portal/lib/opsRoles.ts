import type { OpsRole, OpsRoleAssignment } from "./api";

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
