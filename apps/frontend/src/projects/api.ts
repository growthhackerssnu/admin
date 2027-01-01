import { supabase } from "../lib/supabase";
import { editProjectRequest, requestVersion } from "../site/api";
import type { PublicProject, SiteProjectBlock } from "../site/content";
import type { CreateProjectPayload } from "./lib/projectForm";
import type { EditUnit } from "./lib/whitepaperDoc";

// Projects 앱(/projects) API. 백엔드 경로는 /api/v1/whitepapers다(/api/v1/projects는 dh가 쓴다).
const baseUrl = (
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");

export class ProjectsApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectsApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = (await supabase.auth.getSession()).data.session;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      // FormData는 브라우저가 Content-Type(경계 포함)을 정한다.
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ProjectsApiError(
      payload?.error?.message ?? "알 수 없는 오류가 발생했어요.",
    );
  }
  return payload.data as T;
}

export interface ProjectMember {
  notionPageId: string;
  name: string;
  cohort: number;
  isPm: boolean;
  /** 그핵드인 프로필 사진. 없으면 null(기본 실루엣). */
  photo?: string | null;
}

export interface Project {
  notionPageId: string;
  title: string;
  /** "26-4Q" 형식 */
  quarter: string | null;
  oneLiner: string | null;
  technology: string[];
  industry: string[];
  members: ProjectMember[];
  /** 홈페이지 로고 → Notion 이미지 순. 없으면 기업명으로 기본 썸네일을 그린다. */
  thumbnailUrl: string | null;
  /** 홈페이지(ghsnu.com/PROJECT)에 공개된 프로젝트 제목. 홈페이지에 없으면 null. */
  publicTitle: string | null;
  /** 내가 참여인원에 있는지 */
  isMine: boolean;
  /** 백서 본문을 볼 수 있는지(admin·acting은 전부, alumni는 참여한 것만) */
  canRead: boolean;
  /** 무산된 프로젝트(dh.past_projects.status). 상세에만 온다 — 목록에는 무산 프로젝트가 없다. */
  cancelled?: boolean;
}

export interface RichTextSpan {
  text: string;
  href: string | null;
  bold?: true;
  italic?: true;
  strikethrough?: true;
  underline?: true;
  code?: true;
}

// 서버가 Notion 블록을 화면용으로 줄인 형태(apps/backend/src/hr/lib/whitepapers.ts).
export interface WhitepaperBlock {
  type: string;
  richText?: RichTextSpan[];
  children?: WhitepaperBlock[];
  toggleable?: boolean; // 접히는 제목(heading_1~4)
  checked?: boolean;
  icon?: string | null;
  url?: string | null;
  caption?: RichTextSpan[];
  title?: string;
  hasColumnHeader?: boolean;
  rows?: RichTextSpan[][][];
  columns?: WhitepaperBlock[][];
}

/** 홈페이지 공개 소개 본문 한 줄(서버에 저장된 복사본, 이미지도 복사본). */
export type PublicBlock = SiteProjectBlock;

/** 홈페이지 공개 소개(PR팀이 /pr에서 고치는 것과 같은 레코드). 누구나 본다. */
export type PublicInfo = PublicProject;

/** 공개 소개 수정 요청이 PR팀 승인 대기 중일 때. record는 내가 올렸거나 고칠 수 있을 때만 온다. */
export interface PublicRequest {
  id: string;
  requestedBy: string;
  requestedAt: string;
  editedBy?: string;
  editedAt?: string;
  mine: boolean;
  /** 이 요청을 그대로 고칠 수 있는지(관리자·PR팀·이 프로젝트 PM). 승인은 못 한다. */
  canEdit?: boolean;
  record?: PublicInfo;
}

export interface IntroDraft {
  record: PublicInfo;
  savedAt: string;
}

/** canRead가 false면 notionUrl·blocks가 없고 publicRequest는 null이다. */
export interface ProjectDetail extends Project {
  publicInfo: PublicInfo | null;
  publicRequest: PublicRequest | null;
  /** 내가 임시저장해 둔 공개 소개 */
  publicDraft?: IntroDraft | null;
  /** PM·참여인원·한줄설명·분류·분기·백서 본문을 고칠 수 있는지(관리자·대외협력 팀장·이 프로젝트의 운영진 참여자) */
  canEdit?: boolean;
  /** 공개 소개를 쓰고 요청할 수 있는지(관리자·PR팀·이 프로젝트 참여자) */
  canWriteIntro?: boolean;
  /** 기업 영문명(적어 둔 것, 없으면 공개 소개에 쓴 것) */
  companyNameEn?: string | null;
  /** 무산 처리·되돌리기를 할 수 있는지(관리자·대외협력 팀장) */
  canCancel?: boolean;
  notionUrl?: string;
  blocks?: WhitepaperBlock[];
}

// 상세에서 목록으로 돌아올 때 바로 보여주려고 마지막 목록을 들고 있는다(사용자별).
const lastLists = new Map<string, Project[]>();

export function peekProjects(userId: string): Project[] | undefined {
  return lastLists.get(userId);
}

/** canCreate: "프로젝트 만들기"를 보여줄지(관리자·대외협력 팀장). */
export async function getProjects(
  userId: string,
): Promise<{ projects: Project[]; canCreate: boolean }> {
  const { whitepapers, canCreate } = await request<{
    whitepapers: Project[];
    canCreate?: boolean;
  }>("/api/v1/whitepapers");
  lastLists.set(userId, whitepapers);
  return { projects: whitepapers, canCreate: Boolean(canCreate) };
}

// 목록에서 받아둔 개요 — 상세를 받기 전에 머리 부분을 바로 그리는 데 쓴다.
export function peekProject(
  userId: string,
  notionPageId: string,
): Project | undefined {
  return lastLists.get(userId)?.find((p) => p.notionPageId === notionPageId);
}

// 상세는 사용자별로 10분 동안 재사용한다(본문 이미지 서명 URL은 1시간 유효). 카드에
// 마우스를 올리거나 누르는 순간 미리 받아 두면(prefetchProject) 클릭했을 때 바로 뜬다.
const DETAIL_REUSE_MS = 10 * 60 * 1000;
const NO_THUMBNAIL_REUSE_MS = 15 * 1000;
const details = new Map<
  string,
  { at: number; promise: Promise<ProjectDetail> }
>();

export function getProject(
  notionPageId: string,
  userId: string,
): Promise<ProjectDetail> {
  const key = `${userId}:${notionPageId}`;
  const hit = details.get(key);
  if (hit && Date.now() - hit.at < DETAIL_REUSE_MS) return hit.promise;
  const promise = request<ProjectDetail>(`/api/v1/whitepapers/${notionPageId}`);
  details.set(key, { at: Date.now(), promise });
  promise.then(
    // 썸네일이 아직 없으면 오래 들고 있지 않는다 — 방금 넣은 이미지가 다음에 열 때 보이게.
    (project) => {
      const entry = details.get(key);
      if (!project.thumbnailUrl && entry?.promise === promise) entry.at = Date.now() - DETAIL_REUSE_MS + NO_THUMBNAIL_REUSE_MS;
    },
    () => details.delete(key), // 실패는 재사용하지 않는다
  );
  return promise;
}

export function prefetchProject(notionPageId: string, userId: string): void {
  getProject(notionPageId, userId).catch(() => {});
}

// 공개 소개 작성·수정 요청 — PR팀이 /pr에서 승인해야 공개된다. 받아 둔 상세는 버린다(승인 대기 표시가 바뀌므로).
export async function submitPublicIntro(
  notionPageId: string,
  userId: string,
  record: PublicInfo,
): Promise<PublicRequest> {
  const result = await request<PublicRequest>(
    `/api/v1/whitepapers/${notionPageId}/public-intro`,
    { method: "POST", body: JSON.stringify(record) },
  );
  details.delete(`${userId}:${notionPageId}`);
  return result;
}

/** 대기 중인 요청의 내용을 고친다. 승인되기 전까지 공개되지 않는다. */
export async function editPublicIntroRequest(
  notionPageId: string,
  userId: string,
  pending: PublicRequest,
  record: PublicInfo,
): Promise<PublicRequest> {
  const done = await editProjectRequest(pending.id, record, requestVersion(pending));
  details.delete(`${userId}:${notionPageId}`);
  return { ...pending, record: done.record, editedBy: done.editedBy, editedAt: done.editedAt };
}

/** 쓰던 공개 소개 임시저장(record가 null이면 버린다). */
export async function saveIntroDraft(
  notionPageId: string,
  userId: string,
  record: PublicInfo | null,
): Promise<IntroDraft | null> {
  const path = `/api/v1/whitepapers/${notionPageId}/public-intro/draft`;
  const result = record
    ? await request<IntroDraft>(path, { method: "PUT", body: JSON.stringify(record) })
    : (await request(path, { method: "DELETE" }), null);
  details.delete(`${userId}:${notionPageId}`);
  return result;
}

// --- 프로젝트 만들기·고치기 ---
// 만드는 경로는 서버의 createProject() 하나다(대협 "협업 추가"도 같은 함수). Notion 백서 페이지와
// 대협 프로젝트 행이 함께 생기고, 고친 값은 Notion에 바로 역반영된다.

export interface CompanyOption {
  id: string;
  name: string;
  description: string | null;
  /** 로고용 웹 주소 */
  domain?: string | null;
}

/** 대협의 기존 기업 검색(/api/v1/company-options)을 그대로 쓴다. */
export function searchCompanies(query: string): Promise<CompanyOption[]> {
  return request<CompanyOption[]>(
    `/api/v1/company-options?${new URLSearchParams({ query })}`,
  );
}

/** 기업에 붙어 있는 산업 분류(그 기업의 모든 프로젝트가 같이 쓴다). */
export function getCompanyIndustry(companyId: string): Promise<string[]> {
  return request<string[]>(`/api/v1/company-options/${encodeURIComponent(companyId)}/industry`);
}

/** 기업 영문명(적어 둔 것, 없으면 공개 소개에 쓴 것). */
export function getCompanyNameEn(companyId: string): Promise<string | null> {
  return request<string | null>(`/api/v1/company-options/${encodeURIComponent(companyId)}/name-en`);
}

export interface ProjectOptions {
  technology: string[];
  industry: string[];
}

export function getProjectOptions(): Promise<ProjectOptions> {
  return request<ProjectOptions>("/api/v1/whitepapers/options");
}

/** 만들기 폼의 썸네일을 Notion에 올린다. 돌려받은 id를 만들기 본문의 imageId로 보낸다. */
export async function uploadProjectImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  return (await request<{ imageId: string }>("/api/v1/whitepapers/images", { method: "POST", body: form })).imageId;
}

export async function createProject(
  input: CreateProjectPayload,
): Promise<{ notionPageId: string; templateCopied: boolean }> {
  const result = await request<{ notionPageId: string; templateCopied: boolean }>(
    "/api/v1/whitepapers",
    { method: "POST", body: JSON.stringify(input) },
  );
  lastLists.clear();
  return result;
}

export interface UpdateProjectInput {
  /** 연결된 기업의 영문명 */
  nameEn?: string;
  pmIds?: string[];
  memberIds?: string[];
  oneLiner?: string;
  industry?: string[];
  technology?: string[];
  year?: number;
  quarter?: number;
  side?: boolean;
  companyId?: string;
}

export async function updateProject(
  notionPageId: string,
  userId: string,
  input: UpdateProjectInput,
): Promise<void> {
  await request(`/api/v1/whitepapers/${notionPageId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  // 산업 분류·영문명은 기업의 값이라 같은 기업의 다른 프로젝트 상세도 낡는다.
  if (input.industry || input.nameEn) details.clear();
  details.delete(`${userId}:${notionPageId}`);
  lastLists.clear();
}

/** 무산 처리(cancelled true)와 되돌리기(false). */
export async function setProjectCancelled(notionPageId: string, userId: string, cancelled: boolean): Promise<void> {
  await request(`/api/v1/whitepapers/${notionPageId}/cancellation`, {
    method: "PUT",
    body: JSON.stringify({ cancelled }),
  });
  details.delete(`${userId}:${notionPageId}`);
  lastLists.clear();
}

/** 백서 본문 편집 단위(서버 whitepaperBody.ts의 EditUnit — 모양은 lib/whitepaperDoc.ts). revision은 편집 시작 시점 표시 —
 *  저장할 때 base로 돌려줘 그 사이 Notion에서 바뀌었는지 서버가 본다. */
export interface WhitepaperBody {
  revision: string;
  units: EditUnit[];
}

// 백서를 보는 동안 미리 받아 둔 본문. 오래된 것은 그 사이 Notion에서 바뀌었을 수 있어 다시 받는다.
const BODY_FRESH_MS = 60_000;
let body: { notionPageId: string; at: number; data: Promise<WhitepaperBody> } | null = null;

export function getWhitepaperBody(notionPageId: string): Promise<WhitepaperBody> {
  if (body?.notionPageId === notionPageId && Date.now() - body.at < BODY_FRESH_MS) return body.data;
  const next = { notionPageId, at: Date.now(), data: request<WhitepaperBody>(`/api/v1/whitepapers/${notionPageId}/body`) };
  body = next;
  next.data.then(
    () => (next.at = Date.now()),
    () => body === next && (body = null),
  );
  return next.data;
}

export async function saveWhitepaperBody(
  notionPageId: string,
  userId: string,
  base: string,
  units: EditUnit[],
): Promise<void> {
  body = null; // 저장했거나 거절당했으면 받아 둔 본문은 낡은 것이다.
  await request(`/api/v1/whitepapers/${notionPageId}/body`, {
    method: "PUT",
    body: JSON.stringify({ base, units }),
  });
  details.delete(`${userId}:${notionPageId}`);
}

// 프로필 등 다른 앱에서 백서로 잇는 주소.
export function projectPath(notionPageId: string): string {
  return `/dh/projects/${notionPageId}`;
}

/** 이 백서에 이어진 대협봇 기업과 마지막 연락(대협 권한이 있는 사람만 받는다). */
export interface DhCompanyLink {
  company: { id: string; name: string; domain?: string | null };
  projectCount: number;
  lastContact: {
    sentAt: string;
    outcomeStatus: string | null;
    ownerName: string;
  } | null;
}

// dh의 /api/v1/projects?notionPageId= — 대협이 가져온 프로젝트 행의 Notion ID로 잇는다.
// 이어진 기업이 없으면 null.
export function getDhCompanyLink(
  notionPageId: string,
): Promise<DhCompanyLink | null> {
  return request<DhCompanyLink | null>(
    `/api/v1/projects?${new URLSearchParams({ notionPageId })}`,
  );
}
