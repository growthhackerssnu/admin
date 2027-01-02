const BASE_URL = import.meta.env.VITE_API_BASE_URL;

export class ApiClientError extends Error {
  code: string;
  fieldErrors?: Record<string, string>;
  retryable: boolean;
  constructor(
    code: string,
    message: string,
    opts?: { fieldErrors?: Record<string, string>; retryable?: boolean },
  ) {
    super(message);
    this.code = code;
    this.fieldErrors = opts?.fieldErrors;
    this.retryable = opts?.retryable ?? false;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...rest,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
    });
  } catch {
    throw new ApiClientError(
      "NETWORK",
      "서버에 연결하지 못했어요. 잠시 후 다시 시도해주세요.",
      { retryable: true },
    );
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error;
    // 우리 API의 에러 봉투가 아니면(호스팅 오류 페이지 등) 서버 자체에 닿지 못한 것이다.
    throw new ApiClientError(
      err?.code ?? "UNREACHABLE",
      err?.message ??
        `서버에 연결하지 못했어요(HTTP ${res.status}). 관리자에게 문의하세요.`,
      { fieldErrors: err?.fieldErrors, retryable: err?.retryable ?? true },
    );
  }
  return json.data as T;
}

function idempotencyKey() {
  return crypto.randomUUID();
}

// --- 가입/OTP (로그인 전, 토큰 불필요) ---

export function createSignupRequest(input: {
  cohort: string;
  name: string;
  desiredEmail: string;
  /** 같은 기수에 이름이 같은 사람이 있을 때만 보내는, 명단에 적힌 이메일 */
  listedEmail?: string;
}) {
  return request<{
    signupRequestId: string;
    sentTo: string;
    expiresAt: string;
  }>("/api/auth/signup-requests", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function verifySignupRequest(signupRequestId: string, otp: string) {
  return request<{
    memberId: string;
    email: string;
    role: string;
    displayName: string;
  }>(`/api/auth/signup-requests/${signupRequestId}/verify`, {
    method: "POST",
    body: JSON.stringify({ otp }),
  });
}

// --- 내 정보 (로그인 직후 어디로 보낼지 판단용) ---

export interface Me {
  userId: string;
  email: string;
  displayName: string;
  role: "admin" | "acting" | "alumni";
  redirectPath: string;
  /** 슬랙 백업(/slack)을 쓸 수 있는지 — admin·acting과 19기 이후 알럼나이 */
  slackBackup: boolean;
  /** 운영팀 직책(external_member 등). 팀 화면(대협·PR)을 보이고 숨긴다. */
  opsRoles: string[];
}

export function getMe(token: string) {
  return request<Me>("/api/v1/me", { token });
}

/** 사이드바 화면(AppKey)별 처리할 일 개수. 없는 키는 0. */
export function getNotifications(token: string) {
  return request<{ counts: Partial<Record<string, number>> }>("/api/v1/me/notifications", { token });
}

// --- 관리자: 회원 관리 ---

// 운영팀 직책. 백엔드 core.OpsRole enum과 같은 값이며, 한국어 이름은 화면
// 쪽(AdminMembers)이 갖고 있다 — role 라벨도 같은 방식이다.
// 직책(임원·팀장)은 한 사람이 하나까지, 팀원은 여러 팀을 가질 수 있다.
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

/** 직책이면 cohort가 그 사람의 기수(19기 회장 — 그핵드인 명단에 없으면 null), 팀원이면 null. */
// 운영팀 직책의 한국어 이름(백엔드 src/portal/lib/opsRoles.ts와 같은 목록, 값을 추가하면 양쪽을 같이 고친다).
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

export interface OpsRoleAssignment {
  opsRole: OpsRole;
  cohort: number | null;
}

export interface AdminMember {
  id: string;
  displayName: string;
  cohort: string | null;
  // 그핵드인 프로필(인증한 회원만)과 사진.
  personId: string | null;
  photo: string | null;
  email: string;
  role: "admin" | "acting" | "alumni";
  /** acting에게만 있다(직책 → 팀원 순). acting인데 비어 있으면 아직 직책을 지정하지 않은 회원. */
  opsRoles: OpsRoleAssignment[];
  /** 노션 명단의 직책·소속팀 이력(역대). 권한과는 상관없다. */
  pastRoles: OpsRole[];
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** 관리자 계정이라 이 사람(마스터가 아님)은 바꿀 수 없다. */
  locked: boolean;
  /** 로그인한 본인 — 삭제(비활성화)할 수 없어 고르지 못한다. */
  self?: boolean;
  /** 노션 명단에만 있고 아직 가입하지 않은 사람(unregisteredRow). */
  unregistered?: boolean;
}
export type UnregisteredPerson = { personId: string; displayName: string; cohort: string; photo: string | null; pastRoles: OpsRole[] };

// role과 운영팀 직책은 같이 바뀐다 — alumni가 되면 직책은 사라진다.
// 직책의 기수는 보내지 않는다 — 서버가 그 사람의 기수로 채운다(19기는 19기 회장만).
export type RoleChange =
  // 한 명: teams로 팀원 목록을 통째로 바꾸고 office로 직책을 정한다(null이면 뺀다).
  | { role: "acting"; teams: OpsRole[]; office: OpsRole | null }
  // 여럿: 바꾼 팀만 넣고 뺀다. 각자 지금 직책과 다른 팀은 그대로다.
  | { role: "acting"; addTeams: OpsRole[]; removeTeams: OpsRole[] }
  | { role: "alumni" };

export interface MemberActivity {
  id: string;
  type: "page_view" | "action";
  path: string;
  label: string | null;
  title: string | null; // 상세 페이지면 사람 이름·프로젝트 제목
  at: string;
}

// 회원 활동 기록(최신순 200개씩). 마스터만.
export function listMemberActivity(token: string, memberId: string, before?: string) {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  return request<{ items: MemberActivity[]; nextBefore: string | null }>(
    `/api/v1/admin/members/${encodeURIComponent(memberId)}/events${query}`,
    { token },
  );
}

export function listAdminMembers(token: string) {
  return request<{ items: AdminMember[]; unregistered?: UnregisteredPerson[]; nextCursor: string | null; canPromote?: boolean; canViewActivity?: boolean }>(
    "/api/v1/admin/members?limit=200",
    { token },
  );
}

// "다른 회원으로 보기" 목록. 이미 누군가로 보는 중이어도 진짜 admin 권한으로 읽는다(X-View-As: off → 서버가 무시).
export function listViewAsMembers(token: string) {
  return request<{ items: AdminMember[]; nextCursor: string | null }>("/api/v1/admin/members?limit=200", {
    token,
    headers: { "X-View-As": "off" },
  });
}

export function changeMemberRole(
  token: string,
  memberIds: string[],
  change: RoleChange,
) {
  return request<{
    items: { id: string; role: string; opsRoles: OpsRoleAssignment[] }[];
  }>("/api/v1/admin/members/role", {
    method: "PATCH",
    token,
    headers: { "Idempotency-Key": idempotencyKey() },
    body: JSON.stringify({ memberIds, ...change }),
  });
}

// 관리자로 올리기(마스터 계정만).
export function promoteToAdmin(token: string, memberIds: string[]) {
  return request<{ items: { id: string; role: string }[] }>("/api/v1/admin/members/promote", {
    method: "POST",
    token,
    headers: { "Idempotency-Key": idempotencyKey() },
    body: JSON.stringify({ memberIds }),
  });
}

// 기수 단위 alumni 전환(admin): 그 기수의 acting 전원을 한 번에 alumni로 내린다. 대상은 백엔드가 정한다.
export function cohortToAlumni(token: string, cohort: number) {
  return request<{
    items: { id: string; role: string; opsRoles: OpsRoleAssignment[] }[];
  }>("/api/v1/admin/members/role", {
    method: "PATCH",
    token,
    headers: { "Idempotency-Key": idempotencyKey() },
    body: JSON.stringify({ role: "alumni", cohort }),
  });
}

export type WorkspacePerson = {
  id: string;
  name: string;
  email: string;
  photo: string | null;
  /** 들어와 있는지. 못 읽었으면 null */
  slack: boolean | null;
  slackSentAt: string | null;
  drive: boolean | null;
};
export type SlackInviteLink = { url: string; expiresOn: string };
export type WorkspaceInvite = {
  cohorts: number[];
  cohort: number | null;
  link: SlackInviteLink | null;
  drive: { name: string; canShare: boolean } | null;
  people: WorkspacePerson[];
};
export type WorkspaceInviteResult = { id: string; name: string; email: string; result: "sent" | "in" | "failed" };
export type InviteTarget = "slack" | "drive";
export type InviteMail = { subject: string; body: string; fields: string[] };

export const getWorkspaceInvite = (token: string, cohort?: number) =>
  request<WorkspaceInvite>(`/api/v1/admin/workspace-invite${cohort ? `?cohort=${cohort}` : ""}`, { token });

export const inviteToWorkspace = (token: string, to: InviteTarget, memberIds: string[], link?: SlackInviteLink) =>
  request<{ results: WorkspaceInviteResult[] }>("/api/v1/admin/workspace-invite", { method: "POST", token, body: JSON.stringify({ to, memberIds, link }) });

export const getInviteMail = (token: string) => request<InviteMail>("/api/v1/admin/workspace-invite/mail", { token });

export const saveInviteMail = (token: string, mail: { subject: string; body: string }) =>
  request<InviteMail>("/api/v1/admin/workspace-invite/mail", { method: "PUT", token, body: JSON.stringify(mail) });

export type OperatingCohort = {
  cohort: number;
  /** 마지막으로 운영 기수를 바꿨을 때 Notion을 맞춘 결과 */
  notion: { from: number; to: number; state: "running" | "done" | "failed"; views: number; templates: number; missing: string[]; failed: string[] } | null;
};

export const getOperatingCohort = (token: string) => request<OperatingCohort>("/api/v1/admin/operating-cohort", { token });

export const setOperatingCohort = (token: string, cohort: number) =>
  request<OperatingCohort>("/api/v1/admin/operating-cohort", { method: "PUT", token, body: JSON.stringify({ cohort }) });

export type Invitee = { email: string; name: string; cohort: number };
export type InviteResult = Invitee & {
  status: "invited" | "registered" | "exists" | "failed";
  message?: string;
};

// 회원 일괄 초대(관리자·HR 팀장): 사람마다 그핵드인 프로필과 회원을 만들고 초대 메일을 보낸다.
export function inviteMembers(token: string, people: Invitee[]) {
  return request<{ results: InviteResult[] }>("/api/v1/admin/members", {
    method: "POST",
    token,
    body: JSON.stringify({ people }),
  });
}

export function deactivateMembers(token: string, memberIds: string[]) {
  return request<{ items: { id: string; active: boolean }[] }>(
    "/api/v1/admin/members/deactivate",
    {
      method: "POST",
      token,
      headers: { "Idempotency-Key": idempotencyKey() },
      body: JSON.stringify({ memberIds }),
    },
  );
}

// --- 관리자: 비용 ---

// 청구서가 아니라 사용량 × 단가 추정치다(백엔드 src/portal/lib/costs.ts).
export interface CostLine {
  key: string;
  category: "server" | "llm";
  name: string;
  usage: string;
  costUsd: number | null;
  error?: string;
}

export interface CostSummary {
  period: { month: string; start: string; end: string; current: boolean };
  currency: "USD";
  totals: {
    serverUsd: number;
    llmUsd: number;
    totalUsd: number;
    forecastUsd: number;
    complete: boolean;
  };
  lines: CostLine[];
  llmTrackingSince: string | null;
  llmLimit: LlmLimit;
}

// LLM 월 한도. limitUsd가 null이면 한도 없음, alerted는 이번 달 50% 알림을 보냈는지.
export interface LlmLimit {
  limitUsd: number | null;
  spentUsd: number;
  alerted: boolean;
}

export function getCostSummary(token: string, month?: string) {
  return request<CostSummary>(
    `/api/v1/admin/costs${month ? `?month=${month}` : ""}`,
    { token },
  );
}

export function setLlmLimit(token: string, limitUsd: number | null) {
  return request<LlmLimit>("/api/v1/admin/costs", {
    method: "PUT",
    token,
    body: JSON.stringify({ limitUsd }),
  });
}
