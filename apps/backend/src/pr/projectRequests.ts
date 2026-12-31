import { prisma } from "@/lib/prisma";
import { ApiError } from "@/hr/lib/errors";
import { normalizeId, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { publishProjects } from "./sitePublish";
import { publishIntroImages, stagedRefs, sweepIntroImages } from "./introImages";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";

// 공개 소개를 쓰고 요청할 수 있는 사람: 관리자, PR팀(팀장·팀원 — 승인 큐 권한과 같다), 그 프로젝트의 참여자
// (참여인원에 PM도 들어 있다). 백서 본문을 볼 수 있는 다른 운영진은 못 쓴다.
export function canWritePublicIntro(member: Pick<MemberWithOpsRoles, "role" | "opsRoles">, isParticipant: boolean): boolean {
  return isParticipant || member.role === "admin" || hasOpsRole(member, "pr_lead", "pr_member");
}

// 대기 중인 요청의 내용을 보고 고칠 수 있는 사람: 관리자, PR팀, 그 프로젝트의 PM(알럼나이 PM 포함). PM은 승인은 못 한다.
export function canEditProjectRequest(member: Pick<MemberWithOpsRoles, "role" | "opsRoles">, isPm: boolean): boolean {
  return isPm || member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "pr_lead", "pr_member"));
}

// 공개 소개 요청을 승인·반려할 수 있는 사람: 관리자와 PR 팀장. 승인하면 바로 홈페이지에 공개되므로 PR 팀원은 못 한다.
// 웹(/site/project-requests/:id/approve·reject)과 Slack 승인·반려 버튼이 모두 이 규칙을 쓴다.
export function canReviewProjectRequests(member: Pick<MemberWithOpsRoles, "role" | "opsRoles">): boolean {
  return member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "pr_lead"));
}

export function requireProjectReviewer(member: Pick<MemberWithOpsRoles, "role" | "opsRoles">): void {
  if (!canReviewProjectRequests(member))
    throw new ApiError("FORBIDDEN", "프로젝트 공개 소개는 관리자와 PR 팀장만 승인·반려할 수 있습니다.");
}

// 프로젝트 공개 소개 수정 요청. 관리자·PR팀·그 프로젝트 참여자(canWritePublicIntro)가 프로젝트 앱에서 올리고,
// 관리자·PR 팀장이 /pr에서 승인해야 공개 소개(publicProjects.ts)에 들어가 홈페이지·프로젝트 앱에 보인다.
// 그핵드인 수정 요청(hr.edit_requests)과 같은 흐름이지만 새 테이블 없이 pr.site_content의
// "project-requests" 키에 목록 하나로 둔다. 프로젝트마다 대기 중인 요청은 하나 — 누가 새로 올리면
// 이전 대기 요청을 대신한다(이전 것은 지운다).
// ponytail: 읽고-고쳐-통째로 저장이라 동시에 두 요청이 겹치면 하나가 덮인다. 요청이 잦아지면 테이블로 옮긴다.
// ponytail: 처리한 요청도 지우지 않고 쌓는다. 길어지면 오래된 처리 건을 잘라낸다.

export type ProjectRequestStatus = "pending" | "approved" | "rejected";

export type ProjectRequest = {
  id: string;
  notionPageId: string;
  record: PublicProjectRecord;
  requestedBy: string; // 표시 이름
  requestedById: string; // core.members id
  requestedAt: string;
  status: ProjectRequestStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  note?: string;
  editedBy?: string; // 대기 중에 PR팀이나 PM이 내용을 고쳤으면 마지막으로 고친 사람
  editedAt?: string;
};

const KEY = "project-requests";

export async function loadProjectRequests(): Promise<ProjectRequest[]> {
  const row = await prisma.prSiteContent.findUnique({ where: { key: KEY } });
  return Array.isArray(row?.data) ? (row.data as unknown as ProjectRequest[]) : [];
}

export async function saveProjectRequests(list: ProjectRequest[], updatedBy: string | null) {
  const data = list as unknown as object;
  await prisma.prSiteContent.upsert({
    where: { key: KEY },
    update: { data, updatedBy },
    create: { key: KEY, data, updatedBy },
  });
}

/** 이 프로젝트의 대기 중인 요청. */
export function pendingFor(list: ProjectRequest[], notionPageId: string): ProjectRequest | undefined {
  return list.find((r) => r.status === "pending" && normalizeId(r.notionPageId) === normalizeId(notionPageId));
}

/** 새 요청을 맨 앞에 넣고, 같은 프로젝트의 이전 대기 요청은 뺀다. */
export function addRequest(list: ProjectRequest[], request: ProjectRequest): ProjectRequest[] {
  const replaced = pendingFor(list, request.notionPageId);
  return [request, ...list.filter((r) => r !== replaced)];
}

/** 승인·반려. 대기 중인 요청만 처리할 수 있다(없으면 null). */
export function reviewRequest(
  list: ProjectRequest[],
  id: string,
  review: { status: "approved" | "rejected"; reviewedBy?: string; reviewedAt: string; note?: string },
): { list: ProjectRequest[]; request: ProjectRequest } | null {
  const target = list.find((r) => r.id === id);
  if (!target || target.status !== "pending") return null;
  const request: ProjectRequest = { ...target, ...review };
  return { list: list.map((r) => (r === target ? request : r)), request };
}

/** 요청 내용의 버전. 여럿이 고치므로 화면이 본 내용과 지금 내용이 같은지 이걸로 본다. */
export const requestVersion = (r: Pick<ProjectRequest, "requestedAt" | "editedAt">) => r.editedAt ?? r.requestedAt;

/** 화면이 본 버전(seen)이 지금과 다르면 막는다. Slack 버튼처럼 버전을 모르면 그냥 지난다. */
export function requireSeenVersion(request: ProjectRequest | undefined, seen: string | null | undefined): void {
  if (request?.status === "pending" && seen && seen !== requestVersion(request))
    throw new ApiError("CONFLICT", `${request.editedBy ?? "다른 사람"} 님이 먼저 고쳤어요. 새로고침해서 확인해 주세요.`);
}

/** 대기 중인 요청의 내용만 바꾼다. 요청자와 id는 그대로라 Slack 승인 버튼도 고친 내용을 승인한다. */
export function editRequest(
  list: ProjectRequest[],
  id: string,
  edit: { record: PublicProjectRecord; editedBy: string; editedAt: string },
): { list: ProjectRequest[]; request: ProjectRequest } | null {
  const target = list.find((r) => r.id === id);
  if (!target || target.status !== "pending") return null;
  const request: ProjectRequest = { ...target, ...edit };
  return { list: list.map((r) => (r === target ? request : r)), request };
}

/** 공개 소개 목록에 반영: 같은 프로젝트가 있으면 바꾸고, 없으면 끝에 붙인다. */
export function mergeRecord(records: PublicProjectRecord[], record: PublicProjectRecord): PublicProjectRecord[] {
  const index = records.findIndex((r) => normalizeId(r.notionPageId) === normalizeId(record.notionPageId));
  return index === -1 ? [...records, record] : records.map((r, i) => (i === index ? record : r));
}

/** 관리자·PR 팀장의 승인·반려. 승인하면 요청한 소개를 바로 공개한다. */
export async function reviewProjectRequest(
  id: string,
  status: "approved" | "rejected",
  reviewer: string | null,
  note?: string,
  seen?: string | null,
): Promise<ProjectRequest> {
  const current = await loadProjectRequests();
  requireSeenVersion(current.find((r) => r.id === id), seen);
  const done = reviewRequest(current, id, {
    status,
    reviewedBy: reviewer ?? undefined,
    reviewedAt: new Date().toISOString(),
    note,
  });
  if (!done) throw new ApiError("NOT_FOUND", "대기 중인 요청이 아닙니다. 새로고침해 주세요.");
  let { list, request } = done;
  // 승인하면 바로 홈페이지·프로젝트 앱에 보인다(팀장 승인이 곧 검토라 초안·공개 단계를 다시 거치지 않는다).
  // 참여자가 올린 임시 이미지는 먼저 공개 버킷으로 옮긴다 — 실패하면 공개하지 않는다(introImages.ts).
  if (status === "approved") {
    request = { ...request, record: await publishIntroImages(request.record) };
    list = list.map((r) => (r.id === request.id ? request : r));
    await publishProjects((records) => mergeRecord(records, request.record), reviewer);
  }
  await saveProjectRequests(list, reviewer);
  // 이 프로젝트 임시 이미지 중 남은 대기 요청·임시저장 어디에도 없는 것은 지운다.
  const project = normalizeId(request.notionPageId);
  const drafts = Object.entries(await loadDrafts()).filter(([key]) => key.startsWith(`${project}:`)).map(([, d]) => d.record);
  const pendings = list.filter((r) => r.status === "pending" && normalizeId(r.notionPageId) === project).map((r) => r.record);
  await sweepIntroImages(request.notionPageId, new Set([...drafts, ...pendings].flatMap(stagedRefs)));
  return request;
}

// --- 임시저장 ---
// 공개 소개를 한 번에 다 못 쓰니 쓰던 내용을 사람마다(프로젝트 × 회원) 서버에 둔다. 다른 기기에서 열어도 이어 쓴다.
// 요청을 올리면 그 사람의 임시저장은 지운다. pr.site_content "project-intro-drafts" 키에 객체 하나로 둔다.
// ponytail: 요청 목록과 같은 통째 저장이라 동시 저장이 겹치면 하나가 덮인다. 쓰는 사람이 늘면 테이블로 옮긴다.

export type IntroDraft = { record: PublicProjectRecord; savedAt: string };
const DRAFT_KEY = "project-intro-drafts";
const draftKey = (notionPageId: string, memberId: string) => `${normalizeId(notionPageId)}:${memberId}`;

async function loadDrafts(): Promise<Record<string, IntroDraft>> {
  const row = await prisma.prSiteContent.findUnique({ where: { key: DRAFT_KEY } });
  return row?.data && typeof row.data === "object" && !Array.isArray(row.data)
    ? (row.data as unknown as Record<string, IntroDraft>)
    : {};
}

export async function getIntroDraft(notionPageId: string, memberId: string): Promise<IntroDraft | null> {
  return (await loadDrafts())[draftKey(notionPageId, memberId)] ?? null;
}

/** record가 null이면 지운다. */
export async function saveIntroDraft(
  notionPageId: string,
  memberId: string,
  record: PublicProjectRecord | null,
  by: string,
): Promise<IntroDraft | null> {
  const drafts = await loadDrafts();
  const key = draftKey(notionPageId, memberId);
  const draft = record ? { record, savedAt: new Date().toISOString() } : null;
  if (draft) drafts[key] = draft;
  else if (key in drafts) delete drafts[key];
  else return null;
  const data = drafts as unknown as object;
  await prisma.prSiteContent.upsert({
    where: { key: DRAFT_KEY },
    update: { data, updatedBy: by },
    create: { key: DRAFT_KEY, data, updatedBy: by },
  });
  return draft;
}
