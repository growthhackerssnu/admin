import { refreshNotifications } from "@/components/ui/use-notifications";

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
  const res = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error;
    throw new ApiClientError(
      err?.code ?? "UNKNOWN",
      err?.message ?? "알 수 없는 오류가 발생했어요.",
      { fieldErrors: err?.fieldErrors, retryable: err?.retryable },
    );
  }
  return json.data as T;
}

// --- 내 정보 (디렉토리의 "내 프로필" 카드, dh·hr·admin 전환 side pane 노출 여부 판단용) ---

export interface Me {
  role: "admin" | "acting" | "alumni";
  /** core.members id. 승인 큐에서 본인 요청을 가린다. */
  memberId?: string;
  /** 승인 큐를 볼 수 있는지(admin과 PR 팀장·팀원). */
  canReview: boolean;
  notionPageId: string | null;
  /** 그핵드인 프로필 사진(없으면 null) */
  photo?: string | null;
  /** 그핵드인 이름(가입 때 인증한 항목이 없으면 null) */
  name?: string | null;
  /** 운영팀 직책 이름, 표시 순서대로(예: ["총무", "PR 팀원"]) */
  opsRoles?: string[];
  /** 트리 꾸미기를 쓸 수 있는지(19·20기·마스터) */
  treeAccess?: boolean;
}

export async function getMe(token: string, userId?: string): Promise<Me> {
  const me = await request<Me>("/api/v1/people/me", { token });
  return userId ? remember(userId, "me", me) : me;
}

// --- 디렉토리 목록 (ARCHITECTURE.md §12.2) ---

export interface PersonSummary {
  notionPageId: string;
  name: string;
  cohort: number;
  department: string[];
  /** 노션 "학번"(입학 연도 두 자리, 21 = 21학번). 프로필 수정 요청으로 고친다. */
  studentId?: number | null;
  // 2026-09-30: Notion "직무 계열"이 다중 선택으로 바뀌어 배열이다.
  jobField: string[];
  team: string[];
  position: string | null;
  currentCareerOneLine: string | null;
  linkedin: string | null;
  profileImageUrl: string | null;
  /** 경력 본문 — 목록 응답엔 검색용으로만 온다(상세 응답엔 늘 있음). */
  careersText?: string;
}

// 서버가 옛 형태(직무 계열이 문자열/null)의 캐시를 잠깐 줄 수 있어 배열로 맞춘다.
export function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return typeof value === "string" && value ? [value] : [];
}

// 마지막으로 받은 응답을 메모리에 들고 있다가, 화면에 다시 들어오면 즉시 보여주고
// 그 사이 서버에서 새로 받아 덮어쓴다(stale-while-revalidate). 디렉토리 ↔ 프로필
// 상세를 오갈 때마다 API 왕복을 기다리지 않게 하려는 목적이다. 사용자별로 키를
// 나눠서(로그아웃 후 다른 계정으로 로그인해도) 다른 사람 데이터가 안 섞인다.
const lastResponses = new Map<string, unknown>();

export function peekCached<T>(userId: string, name: string): T | undefined {
  return lastResponses.get(`${userId}:${name}`) as T | undefined;
}

function remember<T>(userId: string, name: string, value: T): T {
  lastResponses.set(`${userId}:${name}`, value);
  return value;
}

/** 지금 활동 중인 회원이 있는 기수(마지막으로 받은 /people 응답). 디렉토리 기수 옆 초록 점. */
export let actingCohorts: number[] = [];
export async function getPeople(token: string, userId?: string): Promise<PersonSummary[]> {
  const res = await request<{ people: PersonSummary[]; actingCohorts?: number[] }>("/api/v1/people", { token });
  const { people } = res;
  actingCohorts = res.actingCohorts ?? actingCohorts;
  const normalized = people.map((p) => ({ ...p, jobField: toStringArray(p.jobField) }));
  return userId ? remember(userId, "people", normalized) : normalized;
}

// --- 프로필 상세 (ARCHITECTURE.md §12.3) ---

export interface PersonDetail extends PersonSummary {
  email: string | null;
  careersText: string;
  activitiesText: string;
  projectsText: string;
  /** projectsText를 "\n"으로 나눈 줄마다 이어질 프로젝트(백서) ID, 없으면 null. */
  projectsTextLinks: (string | null)[];
  /** 같은 줄 프로젝트의 기업 로고(썸네일) URL. 링크 멘션 아이콘으로 쓴다. */
  projectsTextThumbs?: (string | null)[];
}

export async function getPerson(notionPageId: string, token: string): Promise<PersonDetail> {
  const person = await request<PersonDetail>(`/api/v1/people/${notionPageId}`, { token });
  // 이 필드가 생기기 전 배포된 서버도 잠깐 응답할 수 있어 빈 배열로 맞춘다.
  return { ...person, jobField: toStringArray(person.jobField), projectsTextLinks: person.projectsTextLinks ?? [] };
}

// --- 프로필 사진 (본인·관리자·HR 팀장, 승인 없이 바로 바뀐다) ---

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export async function uploadProfilePhoto(notionPageId: string, file: File, token: string): Promise<{ profileImageUrl: string | null; editRequest?: EditRequest | null }> {
  if (!PHOTO_TYPES.includes(file.type)) throw new ApiClientError("VALIDATION_ERROR", "JPG·PNG·WEBP 사진만 올릴 수 있어요.");
  if (file.size > PHOTO_MAX_BYTES) throw new ApiClientError("VALIDATION_ERROR", "사진은 5MB까지 올릴 수 있어요.");
  const form = new FormData();
  form.append("file", file);
  // FormData는 브라우저가 Content-Type(경계 포함)을 정해야 해서 request()를 쓰지 않는다.
  const res = await fetch(`${BASE_URL}/api/v1/people/${notionPageId}/photo`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiClientError(json?.error?.code ?? "UNKNOWN", json?.error?.message ?? "사진을 올리지 못했어요.");
  // editRequest가 있으면 본인 사진이라 승인을 기다린다.
  return json.data;
}

// --- 수정 제출 (ARCHITECTURE.md §12.3, §12.3.1) ---

export interface EditRequestFormValues {
  email: string | null;
  linkedin: string | null;
  currentCareerOneLine: string | null;
  cohort: number;
  jobField: string[];
  department: string[];
  studentId: number | null;
  team: string[];
  careersText: string;
  activitiesText: string;
  projectsText: string;
}

export type EditRequestStatus = "pending" | "approved" | "rejected";

export interface EditRequestDiffEntry {
  before: unknown;
  after: unknown;
}

export interface EditRequest {
  id: string;
  notionPageId: string;
  requesterMemberId: string;
  diff: {
    structuredFields: Record<string, EditRequestDiffEntry>;
    freeTextSections: Record<string, EditRequestDiffEntry>;
  };
  status: EditRequestStatus;
  submittedAt: string;
  reviewedByMemberId: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export function submitEditRequest(values: EditRequestFormValues, token: string) {
  return request<EditRequest>("/api/v1/edit-requests", {
    method: "POST",
    body: JSON.stringify(values),
    token,
  });
}

export async function getMyEditRequests(token: string): Promise<EditRequest[]> {
  const { requests } = await request<{ requests: EditRequest[] }>("/api/v1/edit-requests/mine", { token });
  return requests;
}

// --- 승인 큐 (ARCHITECTURE.md §12.4, admin 전용) ---

export interface AdminEditRequest extends EditRequest {
  requesterName: string;
  requesterCohort: string | null;
  // 요청자의 그핵드인 페이지·사진(프로필을 인증한 회원만).
  requesterPersonId: string | null;
  requesterPhoto: string | null;
  // 대기 중 요청 중 Notion에 아직 없는 새 옵션(오타·중복 검토용). 키는 속성명("직무 계열"/"학과").
  newOptions?: Record<string, string[]>;
  // 초대 뒤 첫 프로필 등록 — 승인하면 ghsnu.com 멤버 목록에 처음 보인다.
  firstRegistration?: boolean;
}

export async function getAdminEditRequests(token: string): Promise<AdminEditRequest[]> {
  const { requests } = await request<{ requests: AdminEditRequest[] }>("/api/v1/admin/edit-requests", { token });
  return requests;
}

export function approveEditRequest(id: string, reviewNote: string | undefined, token: string) {
  return request<EditRequest>(`/api/v1/admin/edit-requests/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ reviewNote }),
    token,
  }).finally(() => void refreshNotifications());
}

export function rejectEditRequest(id: string, reviewNote: string, token: string) {
  return request<EditRequest>(`/api/v1/admin/edit-requests/${id}/reject`, {
    method: "POST",
    body: JSON.stringify({ reviewNote }),
    token,
  }).finally(() => void refreshNotifications());
}

// --- 수정 폼 드롭다운 옵션 (Notion 실제 select 값 그대로) ---

export interface FieldOptions {
  jobField: string[];
  department: string[];
  team: string[];
  cohort: number[];
}

export function getFieldOptions(token: string) {
  return request<FieldOptions>("/api/v1/field-options", { token });
}

// --- 퀘스트 보관함 (/hr/quests) ---

export interface QuestFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  /** 기수 폴더 아래 경로("지원서 퀘스트_배포용 / DS"). 기수 폴더 바로 아래면 빈 문자열. */
  path: string;
  /** 서버가 폴더·파일 이름으로 정한 분류(apps/backend/src/hr/lib/quests.ts). */
  track: QuestTrack;
  type: QuestType;
  /** 확장자·기수 표시를 걷어낸 읽기 쉬운 제목. */
  title: string;
  /** 서버가 고른 최종본. 화면은 기본으로 이것만 보여 준다(작업본·초안·테스트케이스는 false). */
  final: boolean;
}

export type QuestTrack = "DA" | "DS" | "공통";
export type QuestType = "서류 문제" | "면접 문제" | "모범답안·풀이" | "면접 대본" | "채점 기준" | "지원서 양식" | "데이터·코드" | "기타";

export type NotebookCell = { kind: "markdown" | "code"; source: string; output?: string };

/** 앱 안에서 읽을 내용. url이 null이면 getQuestFile(프록시)로 원본을 받는다. */
export type QuestContent =
  | { format: "markdown"; markdown: string }
  /** docx를 mammoth로 바꾼 HTML. 반드시 DOMPurify로 거른 뒤 그린다. */
  | { format: "html"; html: string }
  | { format: "notebook"; cells: NotebookCell[] }
  | { format: "pdf" | "image" | "download"; url: string | null; filename: string };

export interface QuestGroup {
  cohort: number;
  kind: "서류" | "면접";
  files: QuestFile[];
}

export type QuestStage = "서류" | "면접";
export type QuestDraftStatus = "draft" | "done";

/** 앱에서 작성한 퀘스트(hr.quest_drafts) 목록 항목. 본문은 getQuestDraft로 따로 받는다. */
export interface QuestDraftSummary {
  id: string;
  cohort: number;
  stage: QuestStage;
  track: QuestTrack;
  type: QuestType;
  title: string;
  /** draft(작성 중) | done(완료 — 그 기수의 최종본으로 센다) */
  status: QuestDraftStatus;
  /** 가져온 드라이브 파일 id. 앱에서 쓴 퀘스트에서 가져왔으면 "draft:<id>". */
  basedOnFileId: string | null;
  /** 드라이브에 올린 파일 id. 드라이브 목록의 같은 파일은 숨긴다. */
  driveFileId: string | null;
  updatedAt: string;
  updatedByName: string;
}

export interface QuestAttachment {
  id: string;
  path: string;
  name: string;
  contentType: string;
  size: number;
  /** 1시간짜리 서명 URL. Storage를 못 쓰면 null. */
  url: string | null;
}

export interface QuestDraft extends QuestDraftSummary {
  /** 마크다운. 첨부는 att:<첨부 id>로 가리킨다. */
  body: string;
  attachments: QuestAttachment[];
}

export interface QuestBoard {
  quests: QuestGroup[];
  drafts: QuestDraftSummary[];
  /** admin과 HR팀·교육팀만 true(서버가 정한다). */
  canEdit: boolean;
}

export function getQuests(token: string) {
  return request<QuestBoard>("/api/v1/quests", { token });
}

export interface QuestDraftCreate {
  cohort: number;
  stage: QuestStage;
  track: QuestTrack;
  type: QuestType;
  title: string;
  basedOnFileId?: string;
  basedOnDraftId?: string;
}

export function createQuestDraft(input: QuestDraftCreate, token: string) {
  return request<QuestDraft>("/api/v1/quests/drafts", { method: "POST", body: JSON.stringify(input), token });
}

export function getQuestDraft(id: string, token: string) {
  return request<QuestDraft>(`/api/v1/quests/drafts/${encodeURIComponent(id)}`, { token });
}

export type QuestDraftPatch = Partial<Pick<QuestDraft, "title" | "body" | "status" | "stage" | "track" | "type">> & {
  /** 마지막으로 받은 updatedAt. 다르면 CONFLICT(다른 사람이 먼저 고침). */
  baseUpdatedAt: string;
};

export function updateQuestDraft(id: string, patch: QuestDraftPatch, token: string) {
  return request<QuestDraftSummary>(`/api/v1/quests/drafts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch), token });
}

export function deleteQuestDraft(id: string, token: string) {
  return request<{ ok: true }>(`/api/v1/quests/drafts/${encodeURIComponent(id)}`, { method: "DELETE", token });
}

export function uploadQuestDriveFile(id: string, token: string) {
  return request<{ driveFileId: string; webViewLink: string }>(`/api/v1/quests/drafts/${encodeURIComponent(id)}/drive`, { method: "POST", token });
}

// multipart라 request(JSON 헤더)를 못 쓴다.
export async function uploadQuestAttachment(id: string, file: File, token: string): Promise<QuestAttachment> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE_URL}/api/v1/quests/drafts/${encodeURIComponent(id)}/attachments`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiClientError(json?.error?.code ?? "UNKNOWN", json?.error?.message ?? "파일을 올리지 못했어요.");
  return json.data as QuestAttachment;
}

/** 이전 기수 참고용 마크다운. 바꾸지 못하면 markdown: null과 이유. */
export type QuestMarkdown = { markdown: string } | { markdown: null; message: string };

export function getQuestMarkdown(id: string, token: string) {
  return request<QuestMarkdown>(`/api/v1/quests/files/${encodeURIComponent(id)}/markdown`, { token });
}

/** 새 기수의 앱 작성 퀘스트를 모두 지운다. 지난 기수는 CONFLICT. 드라이브에 올린 파일은 남는다. */
export function deleteQuestCohort(cohort: number, token: string) {
  return request<{ cohort: number; deleted: number; uploadedToDrive: number }>(`/api/v1/quests/cohorts/${cohort}`, { method: "DELETE", token });
}

export async function getQuestContent(id: string, token: string) {
  return request<QuestContent>(`/api/v1/quests/files/${encodeURIComponent(id)}/content`, { token });
}

// 파일 응답이라 request(JSON)를 못 쓴다. Authorization을 붙여 받아 blob으로 돌려주고,
// 화면이 blob URL로 띄우거나 내려받는다(주소에 토큰을 싣지 않으려고).
export async function getQuestFile(id: string, token: string): Promise<Blob> {
  const res = await fetch(`${BASE_URL}/api/v1/quests/files/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null))?.error;
    throw new ApiClientError(err?.code ?? "UNKNOWN", err?.message ?? "파일을 받지 못했어요.");
  }
  return res.blob();
}

// --- 지원자 검토 (/hr/recruit, apps/backend/src/hr/lib/recruit.ts) ---

export type RecruitStage = "서류" | "면접";
export type RecruitTrack = "DA" | "DS";
/** track이 없으면 공통 항목 */
export type RecruitCriterion = {
  id: string;
  name: string;
  max: number;
  track?: RecruitTrack | null;
  /** 대분류(예: "Part 3 대기실 퀘스트")·중분류(예: "문제 1 헤드라이너"). 화면에서 묶기만 한다 */
  category?: string;
  group?: string;
  /** 채점 규칙("~까지 말하면 2점, 재질문으로 보충하면 -1") */
  rule?: string;
};
export interface RecruitSetting {
  /** 모집 기수(운영 기수 + 1) */
  cohort: number;
  /** 저장한 적이 있는지(없으면 기본값) */
  saved: boolean;
  /** 서류 비중(%). 면접은 100 - 서류. */
  documentWeight: number;
  interviewWeight: number;
  /** 면접 볼 인원, 면접 뒤 점수만으로 합격시킬 인원, 총 선발 인원 */
  interviewCount: number | null;
  scorePassCount: number | null;
  totalSelect: number | null;
  documentCriteria: RecruitCriterion[];
  interviewCriteria: RecruitCriterion[];
  /** 서류 항목별 채점자 { 항목 id: 회원 id[] }. 없는 항목은 HR팀 누구나 */
  documentAssignments: Record<string, string[]>;
  /** 면접 날짜·시간대 */
  interviewDays: RecruitDay[];
  /** 면접관 { 회원 id: { roles, unavailable(30분 블록 "2026-09-05T10:00") } } */
  interviewerPool: Record<string, { roles?: RecruitRole[]; unavailable?: string[] }>;
  /** 면접 대본(마크다운) */
  interviewScript: string;
  /** 서류 가채점 모델(빈 값 = 대협봇과 같은 모델) */
  aiModel: string;
  /** 드라이브 연결 */
  driveLinks: Partial<Record<RecruitDriveKey, { id: string; name: string; syncedAt?: string }>>;
}
export type RecruitDriveKey = "script" | "memberUnavailable" | "acquaintance" | "applicantAvailability";
export type RecruitRole = "lead" | "da" | "ds" | "staff";
export type RecruitDay = { date: string; from: string; to: string };
export type RecruitAiItem = { score: number; reason: string; evidence: string };
export type RecruitAiDraft = { model: string; at: string; status: "queued" | "done" | "failed"; error?: string; flags: string[]; items: Record<string, RecruitAiItem> };
export type RecruitVerdict = "찬성" | "보류" | "반대";
export type RecruitDecision = "서류 불합격" | "면접 불합격" | "최종 합격";
export type RecruitPerson = { id: string; displayName: string; photo: string | null };
export type RecruitSchedule = { startsAt: string | null; leadId: string | null; daId: string | null; dsId: string | null; staffId: string | null };
export type RecruitInterviewInput = { startsAt: string | null; lead: string | null; da: string | null; ds: string | null; staff: string | null };

/** 단계 점수: 항목별 채점자 평균의 합(100점 환산). 모든 항목이 채점돼야 average가 나온다. */
export type RecruitStageSummary = { average: number | null; graders: number; done: number; total: number };
export interface RecruitApplicantRow {
  id: string;
  name: string;
  email: string;
  /** 전형. 메일에서 못 읽었으면 null */
  track: RecruitTrack | null;
  lastMailAt: string;
  mailCount: number;
  fileCount: number;
  /** 내가 이미 채점한 단계 */
  myStages: RecruitStage[];
  /** 내가 매긴 서류 항목 점수 */
  myDocumentScores: Record<string, number>;
  /** 서류 항목별 채점한 사람 수 */
  documentCounts: Record<string, number>;
  /** 면접 일시(90분 슬롯 시작)와 면접관 회원 id. 안 정했으면 null */
  schedule: RecruitSchedule | null;
  /** 서류 항목별 채점한 사람 id */
  documentGraders: Record<string, string[]>;
  /** 최종 결정(HR 팀장) */
  decision: RecruitDecision | null;
  /** 서류 AI 가채점(채점자가 승인해야 점수가 된다) */
  ai: RecruitAiDraft | null;
  /** 면접 가능 시간(30분 블록). null이면 모름 */
  availability: string[] | null;
  /** 아는 사이라 빼야 하는 면접관 */
  excluded: string[];
  /** 면접관 의견: 면접관이 정해졌으면 Lead·DA·DS·Staff 순서 */
  verdicts: { role: "lead" | "da" | "ds" | "staff" | null; graderId: string | null; verdict: RecruitVerdict | null }[];
  document: RecruitStageSummary;
  /** average는 보정 점수, raw는 면접관 원점수 평균 */
  interview: RecruitStageSummary & { raw: number | null };
  final: number | null;
}
export interface RecruitBoard {
  /** 온라인 지원서 중 아직 접수되지 않았거나 챙겨야 하는 것 */
  forms?: { email: string; name: string; track: RecruitTrack | null; state: "작성 중" | "확인 메일 실패" | "제출 후 수정 중"; updatedAt: string }[];
  setting: RecruitSetting;
  cohorts: number[];
  applicants: RecruitApplicantRow[];
  /** 채점(관리자·HR팀) */
  canEdit: boolean;
  /** 설정(관리자·HR 팀장) */
  canEditSettings: boolean;
  /** 배정 후보(HR 팀장·팀원). 채점 권한이 없으면 빈 목록 */
  graders: RecruitPerson[];
  /** 면접관 후보(활동 중인 학회원) */
  interviewers: RecruitPerson[];
  /** 면접관별 치우침(100점 기준, +면 후함)과 비교에 쓴 지원자 수 */
  interviewerBias: { id: string; bias: number; n: number }[];
  /** 면접 자료(면접문제 PDF 등, 서명 URL 1시간) */
  materials: { name: string; path: string; contentType: string; size: number; url: string | null }[];
  /** 퀘스트 데이터(노트북 실행용, 서명 URL). track이 없으면 공통 */
  questData: { name: string; path: string; contentType: string; size: number; url: string | null; track: RecruitTrack | null }[];
  /** 기록 전체 삭제(관리자와 HR 팀장만) */
  canPurge: boolean;
  /** 내 할 일: 배정된 서류 문제를 다 안 매긴 지원자, 오늘 내 면접인데 점수를 안 낸 지원자 */
  todo: { document: number; interviewToday: number };
  /** 내 회원 id */
  me: string;
}
export interface RecruitApplicantDetail {
  id: string;
  cohort: number;
  name: string;
  email: string;
  track: RecruitTrack | null;
  mails: {
    messageId: string;
    receivedAt: string;
    subject: string;
    body: string;
    /** from: zip에서 푼 파일이면 그 zip 이름 */
    attachments: { name: string; contentType: string; size: number; url: string | null; from?: string }[];
  }[];
  scores: {
    stage: RecruitStage;
    graderId: string;
    graderName: string;
    scores: Record<string, number>;
    comment: string;
    verdict: RecruitVerdict | null;
    updatedAt: string;
    mine: boolean;
  }[];
}

export function getRecruitBoard(token: string, cohort?: number) {
  return request<RecruitBoard>(`/api/v1/recruit${cohort ? `?cohort=${cohort}` : ""}`, { token });
}

export function getRecruitApplicant(id: string, token: string) {
  return request<RecruitApplicantDetail>(`/api/v1/recruit/applicants/${encodeURIComponent(id)}`, { token });
}

export function saveRecruitScore(
  id: string,
  /** scores는 보낸 항목만 바뀐다(null이면 지움). comment를 빼면 그대로 둔다. */
  input: { stage: RecruitStage; scores: Record<string, number | null>; comment?: string; verdict?: RecruitVerdict | null },
  token: string,
) {
  return request<RecruitApplicantDetail>(`/api/v1/recruit/applicants/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(input),
    token,
  });
}

export type RecruitSettingInput = Pick<
  RecruitSetting,
  "documentWeight" | "interviewCount" | "scorePassCount" | "totalSelect" | "documentCriteria" | "interviewCriteria"
>;

export function saveRecruitSetting(input: RecruitSettingInput, token: string) {
  return request<RecruitSetting>("/api/v1/recruit/settings", { method: "PUT", body: JSON.stringify(input), token });
}

export function syncRecruitMail(token: string) {
  return request<{ checked?: number; added?: number; skipped?: string }>("/api/v1/recruit/sync", { method: "POST", token });
}

export function saveRecruitAssignments(assignments: Record<string, string[]>, token: string) {
  return request<RecruitSetting>("/api/v1/recruit/assignments", { method: "PUT", body: JSON.stringify({ assignments }), token });
}

export function saveRecruitInterview(applicantId: string, input: RecruitInterviewInput, token: string) {
  return request<RecruitSchedule | null>(`/api/v1/recruit/interviews/${encodeURIComponent(applicantId)}`, {
    method: "PUT",
    body: JSON.stringify(input),
    token,
  });
}

export function saveRecruitDecision(applicantId: string, decision: RecruitDecision | null, token: string) {
  return request<{ decision: RecruitDecision | null }>(`/api/v1/recruit/applicants/${encodeURIComponent(applicantId)}/decision`, {
    method: "PUT",
    body: JSON.stringify({ decision }),
    token,
  });
}

/** 그 기수의 지원자·메일·첨부·점수·면접 일정·결정을 모두 지운다(관리자와 HR 팀장만). */
export function purgeRecruit(cohort: number, token: string) {
  return request<{ applicants: number; files: number }>(`/api/v1/recruit/purge`, { method: "POST", body: JSON.stringify({ cohort }), token });
}

export function saveRecruitPlan(days: RecruitDay[], token: string) {
  return request<RecruitSetting>("/api/v1/recruit/interview-plan", { method: "PUT", body: JSON.stringify({ days }), token });
}
export function saveRecruitPoolEntry(memberId: string, input: { roles?: RecruitRole[]; unavailable?: string[] }, token: string) {
  return request<RecruitSetting>(`/api/v1/recruit/interviewer-pool/${encodeURIComponent(memberId)}`, { method: "PUT", body: JSON.stringify(input), token });
}
export function saveRecruitAvailability(items: { applicantId: string; availability?: string[] | null; excluded?: string[] }[], token: string) {
  return request<{ saved: number }>("/api/v1/recruit/availability", { method: "PUT", body: JSON.stringify({ items }), token });
}
export type RecruitAutoResult = {
  assigned: { id: string; start: string; panel: Record<RecruitRole, string> }[];
  failed: { id: string; reason: string }[];
};
export function autoRecruitInterviews(apply: boolean, token: string) {
  return request<RecruitAutoResult>("/api/v1/recruit/interviews/auto", { method: "POST", body: JSON.stringify({ apply }), token });
}

// 면접 대본·자료. .docx는 대본으로 바꿔 덮어쓰고, 그 밖의 파일은 면접 자료로 더한다. multipart라 request를 못 쓴다.
export async function uploadRecruitInterviewDoc(file: File, token: string): Promise<{ kind: "script" | "material"; name: string }> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${BASE_URL}/api/v1/recruit/interview-docs`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiClientError(json?.error?.code ?? "UNKNOWN", json?.error?.message ?? "파일을 올리지 못했어요.");
  return json.data;
}
export function saveRecruitInterviewScript(markdown: string, token: string) {
  return request<{ markdown: string }>("/api/v1/recruit/interview-docs", { method: "PUT", body: JSON.stringify({ markdown }), token });
}
export function removeRecruitMaterial(path: string, token: string) {
  return request<{ removed: string }>("/api/v1/recruit/interview-docs", { method: "DELETE", body: JSON.stringify({ path }), token });
}

export function saveRecruitDriveLink(key: RecruitDriveKey, url: string | null, token: string) {
  return request<unknown>("/api/v1/recruit/drive-links", { method: "PUT", body: JSON.stringify({ key, url }), token });
}
export function syncRecruitDriveLink(key: RecruitDriveKey, token: string) {
  return request<{ updated: number; unmatched: string[] }>("/api/v1/recruit/drive-links", { method: "POST", body: JSON.stringify({ key }), token });
}

export async function uploadRecruitQuestData(file: File, track: RecruitTrack | null, token: string) {
  const form = new FormData();
  form.append("file", file);
  form.append("track", track ?? "");
  const res = await fetch(`${BASE_URL}/api/v1/recruit/quest-data`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ApiClientError(json?.error?.code ?? "UNKNOWN", json?.error?.message ?? "파일을 올리지 못했어요.");
  return json.data as { name: string };
}
export function removeRecruitQuestData(path: string, token: string) {
  return request<{ removed: string }>("/api/v1/recruit/quest-data", { method: "DELETE", body: JSON.stringify({ path }), token });
}

export function startRecruitAiGrading(input: { force?: boolean; applicantIds?: string[] }, token: string) {
  return request<{ queued: number }>("/api/v1/recruit/ai-grade", { method: "POST", body: JSON.stringify(input), token });
}
export function saveRecruitAiModel(model: string, token: string) {
  return request<{ model: string }>("/api/v1/recruit/ai-grade", { method: "PUT", body: JSON.stringify({ model }), token });
}

// --- 트리 꾸미기(/hr/people/:id/tree, 19·20기·마스터만) ---

export type TreeWrap = "envelope" | "gift";
export type TreePaper = "snowman" | "candy" | "ginger" | "airmail" | "holly" | "starry" | "manuscript" | "knit";
export interface TreeLetter {
  id: string;
  wrap: TreeWrap;
  x: number;
  y: number;
  mine: boolean;
  /** 내용을 읽을 수 있는지(쓴 사람, 마스터, 받는 사람은 연 편지만·공개 뒤엔 모두). false면 아래가 없다. */
  readable: boolean;
  /** 받는 사람에게만: 공개 전에 연 편지인지. */
  opened?: boolean;
  paper?: TreePaper;
  body?: string;
  /** 쓴 사람이 직접 적은 서명(비어 있을 수 있다). 읽을 수 있으면 누구에게나 보인다. */
  signature?: string;
  /** 쓴 사람: 마스터·쓴 사람 본인에게, 받는 사람에겐 공개 뒤에만 온다. */
  author?: string;
  createdAt?: string;
}
export interface TreeDecoration {
  id: string;
  kind: "emoji" | "classic";
  key: string;
  x: number;
  y: number;
  mine: boolean;
}
export interface Tree {
  owner: { notionPageId: string; name: string; cohort: number };
  /** 편지가 열리는 때: 19기 트리 2027-01-16 18시, 20기 트리 2027-01-08 18시(KST). */
  revealAt: string;
  revealed: boolean;
  /** 받는 사람에게만: 오늘(KST) 한 통 더 열 수 있는지. */
  canOpenToday?: boolean;
  letters: TreeLetter[];
  decorations: TreeDecoration[];
}
export type LetterInput = { wrap: TreeWrap; paper: TreePaper; body: string; signature: string; x: number; y: number };

const treePath = (owner: string) => `/api/v1/trees/${owner}`;
export const getTree = (owner: string, token: string) => request<Tree>(treePath(owner), { token });
export const addTreeLetter = (owner: string, input: LetterInput, token: string) =>
  request<{ id: string }>(`${treePath(owner)}/letters`, { method: "POST", body: JSON.stringify(input), token });
export const updateTreeLetter = (owner: string, id: string, patch: Partial<LetterInput>, token: string) =>
  request<{ ok: true }>(`${treePath(owner)}/letters/${id}`, { method: "PATCH", body: JSON.stringify(patch), token });
export const openTreeLetter = (owner: string, id: string, token: string) =>
  request<{ ok: true }>(`${treePath(owner)}/letters/${id}/open`, { method: "POST", token });
export const deleteTreeLetter = (owner: string, id: string, token: string) =>
  request<{ ok: true }>(`${treePath(owner)}/letters/${id}`, { method: "DELETE", token });
export const addTreeDecoration = (owner: string, input: { kind: "emoji" | "classic"; key: string; x: number; y: number }, token: string) =>
  request<{ id: string }>(`${treePath(owner)}/decorations`, { method: "POST", body: JSON.stringify(input), token });
export const deleteTreeDecoration = (owner: string, id: string, token: string) =>
  request<{ ok: true }>(`${treePath(owner)}/decorations/${id}`, { method: "DELETE", token });
