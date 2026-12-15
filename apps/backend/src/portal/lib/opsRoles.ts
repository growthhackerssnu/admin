import type { OpsRole, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { ApiError } from "./errors";

// 운영팀 직책 한 곳. DB enum(core.OpsRole)과 화면에 보이는 한국어 이름, 그리고
// "직책(한 사람이 하나만, 기수마다 한 명)"과 "팀원(여럿)"의 구분을 여기서만 정의한다.
//
// 한 회원이 여러 개를 가질 수 있다(core.member_ops_roles): 직책은 하나까지, 팀원은 여러 팀.
// 예: 총무이면서 대외협력 팀원·에듀 팀원, 회장이면서 PR 팀원.
//
// OPS_ROLES는 어드민 화면의 표시 순서이기도 하다(임원 → 팀장 → 팀원).
// 아래 Record<OpsRole, ...>들 덕분에 packages/db에 enum 값을 추가하고 이 파일을
// 안 고치면 타입 검사에서 걸린다.
export const OPS_ROLES = [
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
] as const satisfies readonly OpsRole[];

export const OPS_ROLE_LABEL: Record<OpsRole, string> = {
  president: "회장",
  vice_president: "부회장",
  treasurer: "총무",
  external_lead: "대외협력 팀장",
  hr_lead: "HR 팀장",
  pr_lead: "PR 팀장",
  edu_lead: "에듀 팀장",
  external_member: "대외협력 팀원",
  hr_member: "HR 팀원",
  pr_member: "PR 팀원",
  edu_member: "에듀 팀원",
};

// 직책: 한 사람이 하나만 가질 수 있고, 같은 직책은 기수마다 한 명이다. 팀원만 여럿이다.
// 같은 규칙이 DB에도 부분 유니크 인덱스(member_ops_roles_*_key)로 걸려 있다 — 여기서
// 먼저 검사하는 건 "누가 이미 그 직책인지"를 알려주는 오류 메시지를 만들기 위해서고,
// 동시 요청 같은 경합의 마지막 방어선은 DB 인덱스다.
const OFFICE: Record<OpsRole, boolean> = {
  president: true,
  vice_president: true,
  treasurer: true,
  external_lead: true,
  hr_lead: true,
  pr_lead: true,
  edu_lead: true,
  external_member: false,
  hr_member: false,
  pr_member: false,
  edu_member: false,
};

export const OFFICE_ROLES = OPS_ROLES.filter((role) => OFFICE[role]);
export const TEAM_ROLES = OPS_ROLES.filter((role) => !OFFICE[role]);

export function isOfficeOpsRole(role: OpsRole): boolean {
  return OFFICE[role];
}

export function opsRoleLabel(role: OpsRole): string {
  return OPS_ROLE_LABEL[role];
}

// "19기 회장"처럼 보여줄 이름. 직책의 기수는 그 사람의 기수다. 기수를 모르면 이름만.
export function opsRoleTitle(role: { opsRole: OpsRole; cohort: number | null }): string {
  return role.cohort ? `${role.cohort}기 ${OPS_ROLE_LABEL[role.opsRole]}` : OPS_ROLE_LABEL[role.opsRole];
}

// 로그인한 회원은 직책까지 같이 읽는다 — 네 도메인의 getAuthenticatedMember가 이 include를 쓴다.
export const memberWithOpsRoles = { opsRoles: true } satisfies Prisma.MemberInclude;
export type MemberWithOpsRoles = Prisma.MemberGetPayload<{ include: typeof memberWithOpsRoles }>;

// 다음 기수 직책(Jay 2026-12-13): 인수인계 전 20기 직책도 화면·버튼은 보이지만 작동하지는 않는다.
// 그래서 보기 요청(GET·HEAD)은 모든 직책으로, 바꾸는 요청(POST·PUT·PATCH·DELETE)은 운영 기수 직책만으로 판정한다.
// 운영 기수는 pr/site.ts loadOperatingCohort: 활성 acting 중 가장 오래된 기수(관리자 > 회원 관리 "운영 기수 변경"으로 넘긴다).
// 기수를 모르는 직책(cohort null)은 그대로 둔다. 슬랙 버튼·MCP처럼 요청 종류로 못 가르는 곳은 늘 운영 기수 직책만.
const COHORT_TTL_MS = 60_000;
let cohortCache: { value: number; until: number } | null = null;
async function operatingCohort(): Promise<number> {
  if (cohortCache && cohortCache.until > Date.now()) return cohortCache.value;
  // pr/site.ts가 이 파일을 (auth를 거쳐) 불러오므로 정적 import면 순환이 된다.
  const { loadOperatingCohort } = await import("@/pr/site");
  const value = await loadOperatingCohort();
  cohortCache = { value, until: Date.now() + COHORT_TTL_MS };
  return value;
}

export function currentOpsRoles<R extends { cohort: number | null }>(roles: readonly R[], cohort: number): R[] {
  return roles.filter((r) => r.cohort == null || r.cohort === cohort);
}

// 거른 직책(다른 기수)은 waitingOpsRoles에 남긴다: 권한이 없다는 오류에 "인수인계 뒤부터 작동"을 붙이는 데 쓴다.
export async function withCurrentOpsRoles<M extends { opsRoles: { cohort: number | null }[] }>(
  member: M | null,
): Promise<(M & { waitingOpsRoles?: M["opsRoles"] }) | null> {
  // 기수가 적힌 직책이 없으면 거를 것도 없다(운영 기수를 읽지 않는다).
  if (!member || !member.opsRoles.some((r) => r.cohort != null)) return member;
  const current = currentOpsRoles(member.opsRoles, await operatingCohort());
  if (current.length === member.opsRoles.length) return member;
  return { ...member, opsRoles: current, waitingOpsRoles: member.opsRoles.filter((r) => !current.includes(r)) };
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
export async function opsRolesForRequest<M extends { opsRoles: { cohort: number | null }[] }>(req: Request, member: M): Promise<M> {
  if (READ_METHODS.has(req.method.toUpperCase())) return member;
  return (await withCurrentOpsRoles(member))!;
}

/** 권한 거절(FORBIDDEN)이 다음 기수 직책 때문일 수 있으면 그 사실을 덧붙인 메시지. 아니면 null. */
export function waitingRoleMessage(member: unknown, message: string): string | null {
  const waiting = (member as { waitingOpsRoles?: { cohort: number | null }[] } | null)?.waitingOpsRoles;
  if (!waiting?.length) return null;
  const cohort = waiting.find((r) => r.cohort)?.cohort;
  return `${message} (${cohort ? `${cohort}기 ` : ""}직책은 인수인계 뒤부터 작동해요.)`;
}

// 권한 판정은 이 함수로만 한다. 직책을 여럿 가질 수 있어서 member.opsRole 같은 단일 값은 없다.
export function hasOpsRole(member: { opsRoles: readonly { opsRole: OpsRole }[] }, ...roles: OpsRole[]): boolean {
  return member.opsRoles.some((r) => roles.includes(r.opsRole));
}

// 보여줄 때: 팀장이면 같은 팀 팀원은 뺀다("PR 팀장 · PR 팀원" → "PR 팀장"). 권한 판정엔 쓰지 않는다.
export function withoutLedTeamMember<T extends { opsRole: OpsRole }>(roles: readonly T[]): T[] {
  const led = new Set(roles.filter((r) => r.opsRole.endsWith("_lead")).map((r) => r.opsRole.replace("_lead", "")));
  return roles.filter((r) => !(r.opsRole.endsWith("_member") && led.has(r.opsRole.replace("_member", ""))));
}

// 표시 순서(임원 → 팀장 → 팀원)로 정렬한다.
export function sortOpsRoles<T extends { opsRole: OpsRole }>(roles: readonly T[]): T[] {
  return [...roles].sort((a, b) => OPS_ROLES.indexOf(a.opsRole) - OPS_ROLES.indexOf(b.opsRole));
}

// 그 사람의 다음 팀원 목록. teams가 있으면 그걸로 바꾸고(한 명일 때), 없으면 지금 팀에
// addTeams를 넣고 removeTeams를 뺀다(여럿일 때 — 각자 원래 있던 다른 팀은 그대로).
export function nextTeams(
  current: { opsRole: OpsRole }[],
  teams: OpsRole[] | undefined,
  addTeams: OpsRole[],
  removeTeams: OpsRole[],
): OpsRole[] {
  if (teams) return teams;
  const kept = current.map((r) => r.opsRole).filter((role) => !isOfficeOpsRole(role) && !removeTeams.includes(role));
  return [...new Set([...kept, ...addTeams])];
}

// 기수 단위로 alumni 전환할 대상: acting 중 그 기수인 사람 전원(비활성 계정 포함 — 비활성화는 role을
// 바꾸지 않는다). admin은 acting이 아니라 애초에 빠진다. 그 기수가 유일한 acting 기수면 거부한다 —
// 다 내리면 운영 기수(operatingCohortOf, 활성 acting 기준)가 오늘 날짜 추정으로 넘어가 버린다.
// cohort는 그핵드인 명단의 기수다(모르면 null — 그 사람은 어느 기수로도 뽑히지 않는다).
export function cohortAlumniTargets(
  acting: readonly { id: string; cohort: number | null; active: boolean }[],
  cohort: number,
): string[] {
  const ids = acting.filter((m) => m.cohort === cohort).map((m) => m.id);
  if (ids.length === 0) throw new ApiError("NOT_FOUND", `${cohort}기에 acting인 회원이 없습니다.`);
  if (!acting.some((m) => m.active && m.cohort !== null && m.cohort !== cohort)) {
    throw new ApiError(
      "VALIDATION_ERROR",
      `${cohort}기가 지금 유일한 acting 기수라 통째로 alumni로 내릴 수 없습니다. 다음 기수를 먼저 등록하거나 acting으로 올리세요.`,
      { fieldErrors: { cohort: "유일한 acting 기수" } },
    );
  }
  return ids;
}

// admin의 "다른 권한으로 보기"(X-View-As 헤더) 값:
//   "alumni", "acting", "acting:treasurer,pr_member" — admin 계정 그대로 role·직책만 바꾼다.
//   "member:<회원 id>" — 그 회원으로 본다(이름·기수·직책·참여 프로젝트까지 그 사람). 마스터만. admin 계정·비활성 계정은 안 된다.
// 알 수 없는 값이면 null(그대로 admin). 네 도메인 인증이 모두 이걸 쓴다.
export async function applyViewAs<M extends MemberWithOpsRoles>(member: M, value: string): Promise<M | null> {
  if (value.startsWith("member:")) {
    if (!member.master) return null;
    const target = await prisma.member.findUnique({ where: { id: value.slice("member:".length) }, include: memberWithOpsRoles });
    if (!target || !target.active || target.role === "admin") return null;
    return { ...member, ...target };
  }
  const [role, list = ""] = value.split(":");
  if (role !== "acting" && role !== "alumni") return null;
  const roles = list ? list.split(",") : [];
  if (role === "alumni" && roles.length) return null;
  if (!roles.every((r): r is OpsRole => (OPS_ROLES as readonly string[]).includes(r))) return null;
  return {
    ...member,
    role,
    opsRoles: roles.map((opsRole) => ({ memberId: member.id, opsRole, cohort: null, createdAt: new Date(0) })),
  };
}
