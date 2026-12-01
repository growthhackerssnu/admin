// 홈페이지 초안 → 공개.
//
// /pr에서 저장하거나 공개 소개 요청을 승인하면 초안("home:draft"·"projects:draft")에만 들어간다.
// 관리자·PR 팀장이 /pr/publish에서 [공개]를 눌러야 ghsnu.com이 읽는 키("home"·"projects")로 옮겨진다.
// 공개할 때마다 그때 공개된 내용을 "history:<시각>"에 통째로 남겨, 그 버전으로 되돌릴 수 있다.
// 모두 pr.site_content(키-값) 한 테이블이라 스키마 변경이 없다.
import { stagingStatus } from "./staging";
import { prisma } from "@/lib/prisma";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { loadPublicProjects, normalizeId, savePublicProjects, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { addPublishedProjectsToProfiles } from "@/hr/lib/profileProjects";
import { ApiError } from "@/nut/lib/errors";

export const HOME = "home";
const HOME_DRAFT = "home:draft";
const PROJECTS = "projects";
const PROJECTS_DRAFT = "projects:draft";
const HISTORY_PREFIX = "history:";
const HISTORY_SHOWN = 20;

export const sitePublishAccess = {
  allow: (member: MemberWithOpsRoles) => member.role === "admin" || hasOpsRole(member, "pr_lead"),
  message: "홈페이지 공개는 관리자와 PR 팀장만 할 수 있습니다.",
};

// 공개 응답 메모(app/api/v1/site/route.ts)가 공개·되돌리기 뒤에 바로 비도록 세는 숫자.
let liveVersion = 0;
export const getLiveVersion = () => liveVersion;

const read = async (key: string) => prisma.prSiteContent.findUnique({ where: { key } });
const write = (key: string, data: object, updatedBy: string) =>
  prisma.prSiteContent.upsert({ where: { key }, update: { data, updatedBy }, create: { key, data, updatedBy } });

export type DraftState = {
  pending: boolean;
  updatedAt: Date | null;
  updatedBy: string | null;
};

/**
 * 공개 대기 중인 페이지 변경 수(사이드바 알림): 글·사진 초안(있으면 1) + staging에만 있는 코드 변경(있으면 1).
 * 미리보기·공개 화면의 '페이지 변경' 탭 숫자와 같은 규칙.
 * GitHub를 못 읽으면 초안만 센다.
 */
export async function pagesAwaitingPublish(): Promise<number> {
  const [drafts, code] = await Promise.all([
    prisma.prSiteContent.count({ where: { key: { in: [HOME_DRAFT, PROJECTS_DRAFT] } } }),
    stagingStatus().then((status) => (status.ahead.length ? 1 : 0)).catch(() => 0),
  ]);
  return (drafts ? 1 : 0) + code;
}

/** 편집 화면이 쓰는 내용: 초안이 있으면 초안, 없으면 지금 공개된 것. */
export async function loadEditable() {
  const [home, homeDraft, projectsDraft, live] = await Promise.all([
    read(HOME),
    read(HOME_DRAFT),
    read(PROJECTS_DRAFT),
    loadPublicProjects(true),
  ]);
  const drafts = [homeDraft, projectsDraft].filter((row) => row !== null);
  const latest = drafts.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
  return {
    content: (homeDraft ?? home)?.data ?? null,
    publicProjects: projectsDraft ? (projectsDraft.data as unknown as PublicProjectRecord[]) : live,
    published: { content: home?.data ?? null, publicProjects: live, updatedAt: home?.updatedAt ?? null },
    draft: { pending: drafts.length > 0, updatedAt: latest?.updatedAt ?? null, updatedBy: latest?.updatedBy ?? null } as DraftState,
  };
}

export async function saveDraft(content: object, publicProjects: PublicProjectRecord[] | undefined, by: string) {
  await write(HOME_DRAFT, content, by);
  if (publicProjects) await write(PROJECTS_DRAFT, publicProjects as unknown as object, by);
}

/** 승인 큐: 공개 소개를 초안 목록에 넣는다(초안이 없으면 지금 공개된 목록에서 시작). */
export async function updateDraftProjects(update: (records: PublicProjectRecord[]) => PublicProjectRecord[], by: string) {
  const draft = await read(PROJECTS_DRAFT);
  const base = draft ? (draft.data as unknown as PublicProjectRecord[]) : await loadPublicProjects(true);
  await write(PROJECTS_DRAFT, update(base) as unknown as object, by);
}

async function makeLive(home: object | null, projects: PublicProjectRecord[] | null, by: string, kind: "publish" | "restore") {
  if (home) await write(HOME, home, by);
  if (projects) await savePublicProjects(projects, by);
  const [liveHome, liveProjects] = await Promise.all([read(HOME), loadPublicProjects(true)]);
  const at = new Date().toISOString();
  await write(`${HISTORY_PREFIX}${at}`, { kind, at, by, home: liveHome?.data ?? null, projects: liveProjects }, by);
  liveVersion++;
}

export async function publishDraft(by: string) {
  const [homeDraft, projectsDraft] = await Promise.all([read(HOME_DRAFT), read(PROJECTS_DRAFT)]);
  if (!homeDraft && !projectsDraft) throw new ApiError("BAD_REQUEST", "공개할 변경이 없습니다.");
  const projects = projectsDraft ? (projectsDraft.data as unknown as PublicProjectRecord[]) : null;
  const wasLive = new Set((await loadPublicProjects(true)).map((r) => normalizeId(r.notionPageId)));
  await makeLive((homeDraft?.data as object | undefined) ?? null, projects, by, "publish");
  await prisma.prSiteContent.deleteMany({ where: { key: { in: [HOME_DRAFT, PROJECTS_DRAFT] } } });
  // 처음 공개된 프로젝트는 참여인원의 그핵드인 Projects에 줄을 붙인다(링크는 프로필 화면이 단다). 실패해도 공개는 됐다.
  const fresh = (projects ?? []).filter((r) => !wasLive.has(normalizeId(r.notionPageId)));
  await addPublishedProjectsToProfiles(fresh).catch((error) => console.error("[site-publish] 프로필 Projects 줄 붙이기 실패", error));
}

export async function discardDraft() {
  await prisma.prSiteContent.deleteMany({ where: { key: { in: [HOME_DRAFT, PROJECTS_DRAFT] } } });
}

export async function listHistory() {
  const rows = await prisma.prSiteContent.findMany({
    where: { key: { startsWith: HISTORY_PREFIX } },
    orderBy: { key: "desc" },
    take: HISTORY_SHOWN,
  });
  return rows.map((row) => {
    const data = row.data as { kind?: string; at?: string; by?: string };
    return { id: row.key.slice(HISTORY_PREFIX.length), kind: data.kind ?? "publish", at: data.at ?? row.key, by: data.by ?? row.updatedBy };
  });
}

/** 예전에 공개했던 버전을 다시 공개한다. 초안은 건드리지 않는다. */
export async function restoreHistory(id: string, by: string) {
  const row = await read(`${HISTORY_PREFIX}${id}`);
  if (!row) throw new ApiError("NOT_FOUND", "그 공개 기록이 없습니다.");
  const data = row.data as { home: object | null; projects: PublicProjectRecord[] | null };
  await makeLive(data.home, data.projects, by, "restore");
}
