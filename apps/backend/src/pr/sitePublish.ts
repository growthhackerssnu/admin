// 홈페이지 초안 → 공개.
//
// 페이지 글·사진은 /pr에서 저장하면 초안("home:draft")에만 들어가고, 관리자·PR 팀장이 /pr/publish에서
// [공개]를 눌러야 ghsnu.com이 읽는 키("home")로 옮겨진다(staging 코드 변경과 같이 본다).
// 프로젝트 공개 소개는 DB 내용일 뿐이라 초안을 거치지 않는다: /pr에서 저장하거나 요청을 승인하면 바로
// "projects" 키에 들어간다(publishProjects). 예전 "projects:draft" 키는 쓰지 않는다.
// 공개할 때마다 그때 공개된 내용을 "history:<시각>"에 통째로 남겨, 그 버전으로 되돌릴 수 있다.
// 모두 pr.site_content(키-값) 한 테이블이라 스키마 변경이 없다.
import { stagingStatus } from "./staging";
import { prisma } from "@/lib/prisma";
import { readSiteContent } from "@/lib/siteContent";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { loadPublicProjects, normalizeId, savePublicProjects, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { addPublishedProjectsToProfiles } from "@/hr/lib/profileProjects";
import { ApiError } from "@/nut/lib/errors";

export const HOME = "home";
const HOME_DRAFT = "home:draft";
const HISTORY_PREFIX = "history:";
const HISTORY_SHOWN = 20;

export const sitePublishAccess = {
  allow: (member: MemberWithOpsRoles) => member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "pr_lead")),
  message: "홈페이지 공개는 관리자와 PR 팀장만 할 수 있습니다.",
};

// 공개 응답 메모(app/api/v1/site/route.ts)가 공개·되돌리기 뒤에 바로 비도록 세는 숫자.
let liveVersion = 0;
export const getLiveVersion = () => liveVersion;

const read = (key: string) => (key.startsWith(HISTORY_PREFIX) ? prisma.prSiteContent.findUnique({ where: { key } }) : readSiteContent(key)); // 공개 기록은 가끔만 읽어 기억하지 않는다
const write = (key: string, data: object, updatedBy: string | null) =>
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
    prisma.prSiteContent.count({ where: { key: HOME_DRAFT } }),
    stagingStatus().then((status) => (status.ahead.length ? 1 : 0)).catch(() => 0),
  ]);
  return (drafts ? 1 : 0) + code;
}

/** 편집 화면이 쓰는 내용: 초안이 있으면 초안, 없으면 지금 공개된 것. */
export async function loadEditable() {
  const [home, homeDraft, live] = await Promise.all([read(HOME), read(HOME_DRAFT), loadPublicProjects(true)]);
  return {
    content: (homeDraft ?? home)?.data ?? null,
    publicProjects: live,
    published: { content: home?.data ?? null, publicProjects: live, updatedAt: home?.updatedAt ?? null },
    draft: { pending: homeDraft !== null, updatedAt: homeDraft?.updatedAt ?? null, updatedBy: homeDraft?.updatedBy ?? null } as DraftState,
  };
}

// 필드 순서를 무시하고 같은지(jsonb는 키 순서를 바꿔 저장한다).
const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)]))
      : v;
export const sameJson = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** 페이지 글·사진 초안 저장. 지금 공개된 것과 같으면 초안을 두지 않는다(공개 대기로 안 뜨게). */
export async function saveDraft(content: object, by: string | null) {
  const home = await read(HOME);
  if (home && sameJson(home.data, content)) await prisma.prSiteContent.deleteMany({ where: { key: HOME_DRAFT } });
  else await write(HOME_DRAFT, content, by);
}

/** 공개 소개를 고쳐 바로 공개한다(/pr 저장·요청 승인). 바뀐 게 없으면 아무것도 안 한다. */
export async function publishProjects(update: (records: PublicProjectRecord[]) => PublicProjectRecord[], by: string | null) {
  const live = await loadPublicProjects(true);
  const next = update(live);
  if (sameJson(live, next)) return;
  await makeLive(null, next, by, "publish");
  // 처음 공개된 프로젝트는 참여인원의 그핵드인 Projects에 줄을 붙인다(링크는 프로필 화면이 단다). 실패해도 공개는 됐다.
  const wasLive = new Set(live.map((r) => normalizeId(r.notionPageId)));
  const fresh = next.filter((r) => !wasLive.has(normalizeId(r.notionPageId)));
  await addPublishedProjectsToProfiles(fresh).catch((error) => console.error("[site-publish] 프로필 Projects 줄 붙이기 실패", error));
}

// by가 null(master 계정)이면 공개 기록(history)을 남기지 않는다.
async function makeLive(home: object | null, projects: PublicProjectRecord[] | null, by: string | null, kind: "publish" | "restore") {
  if (home) await write(HOME, home, by);
  if (projects) await savePublicProjects(projects, by);
  liveVersion++;
  if (by === null) return;
  const [liveHome, liveProjects] = await Promise.all([read(HOME), loadPublicProjects(true)]);
  const at = new Date().toISOString();
  await write(`${HISTORY_PREFIX}${at}`, { kind, at, by, home: liveHome?.data ?? null, projects: liveProjects }, by);
}

export async function publishDraft(by: string | null) {
  const homeDraft = await read(HOME_DRAFT);
  if (!homeDraft) throw new ApiError("BAD_REQUEST", "공개할 변경이 없습니다.");
  await makeLive(homeDraft.data as object, null, by, "publish");
  await prisma.prSiteContent.deleteMany({ where: { key: HOME_DRAFT } });
}

export async function discardDraft() {
  await prisma.prSiteContent.deleteMany({ where: { key: HOME_DRAFT } });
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
export async function restoreHistory(id: string, by: string | null) {
  const row = await read(`${HISTORY_PREFIX}${id}`);
  if (!row) throw new ApiError("NOT_FOUND", "그 공개 기록이 없습니다.");
  const data = row.data as { home: object | null; projects: PublicProjectRecord[] | null };
  await makeLive(data.home, data.projects, by, "restore");
}
