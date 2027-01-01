import { actorName } from "@/portal/lib/actor";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readSiteContent } from "@/lib/siteContent";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { getAuthenticatedMember } from "@/nut/lib/auth";
import { ApiError, errorBody, successBody } from "@/nut/lib/errors";
import { parseBody } from "@/nut/lib/respond";
import { publicProjectSchema } from "@/hr/lib/publicProjects";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { sanitizeSiteContent } from "@/pr/sanitize";
import { canReviewProjectRequests } from "@/pr/projectRequests";
import { getSiteLists, settingsFrom, siteEditAccess } from "@/pr/site";
import { getLiveVersion, HOME, loadEditable, publishProjects, saveDraft, sitePublishAccess } from "@/pr/sitePublish";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";

// PR팀 홈페이지(/site — ghsnu.com 복제본, apps/frontend/public/site). 보기는 로그인 없이 누구나,
// 저장은 admin과 PR팀만(siteEditAccess). content는 /pr에서 고친 블록 HTML과 숨길 항목뿐이고,
// 저장한 적이 없으면 null이다(복제본 그대로).
// 저장은 초안에만 들어가고, 관리자·PR 팀장이 /pr/publish에서 공개해야 ghsnu.com에 보인다(src/pr/sitePublish.ts).
// 프로젝트(공개 소개만, 백서 아님)·멤버(그핵드인)·회장단(운영 기수의 회장·부회장 — 인사말·연락처)은 저장하지 않고 그때그때 읽는다(src/pr/site.ts).
// ?all=1(편집·미리보기)은 로그인한 admin·acting에게만: 초안(없으면 공개본), 숨긴 항목, 공개 소개 원본,
// 연결할 백서 목록(제목만), 지금 공개된 내용(비교용), 공개 권한까지 준다.

// draft=true는 staging.ghsnu.com(미리보기·공개 탭의 미리보기)용: 공개 전 초안을 그대로 보여 준다.
// 초안도 곧 공개될 글이라 로그인 없이 준다(staging은 noindex).
async function publicBody(requestId: string, draft = false) {
  const row = draft
    ? await loadEditable().then((e) => ({ data: e.content, updatedAt: e.draft.updatedAt ?? e.published.updatedAt, records: e.publicProjects }))
    : await readSiteContent(HOME).then((r) => r && { ...r, records: undefined });
  const settings = settingsFrom(row?.data);
  // Notion이 잠깐 안 돼도 홈페이지 글은 보여준다.
  const lists = await getSiteLists(settings, row?.records).catch((error) => {
    console.error(`[${requestId}] site lists`, error);
    return { records: [], projects: [], people: [], leaders: null, stats: null, recent: null, internal: [] };
  });
  return successBody(
    {
      content: row?.data ?? null,
      updatedAt: row?.updatedAt ?? null,
      projects: lists.projects.filter((p) => !p.hidden),
      people: lists.people.filter((p) => !p.hidden),
      leaders: lists.leaders,
      stats: lists.stats,
      recent: lists.recent,
      internal: lists.internal,
    },
    requestId,
  );
}

async function editorBody(member: MemberWithOpsRoles, requestId: string) {
  const editable = await loadEditable();
  const settings = settingsFrom(editable.content);
  const lists = await getSiteLists(settings, editable.publicProjects).catch((error) => {
    console.error(`[${requestId}] site lists`, error);
    return { records: editable.publicProjects, projects: [], people: [], leaders: null, stats: null, recent: null, internal: [] };
  });
  // 운영 기수를 초안에서 바꿨으면, 지금 공개된 화면의 회장단은 공개본 설정으로 따로 구한다.
  const liveSettings = settingsFrom(editable.published.content);
  const liveLeaders =
    liveSettings.termCohort === settings.termCohort
      ? lists.leaders
      : await getSiteLists(liveSettings, editable.published.publicProjects).then((l) => l.leaders, () => null);
  const whitepapers = await getWhitepaperList()
    .then((list) => list.map((w) => ({ id: w.notionPageId, title: w.title, quarter: w.quarter })))
    .catch(() => []);
  return successBody(
    {
      content: editable.content,
      updatedAt: editable.draft.updatedAt ?? editable.published.updatedAt,
      projects: lists.projects,
      people: lists.people,
      leaders: lists.leaders,
      stats: lists.stats,
      recent: lists.recent,
      internal: lists.internal,
      publicProjects: editable.publicProjects,
      whitepapers,
      published: { ...editable.published, leaders: liveLeaders },
      draft: editable.draft,
      canPublish: sitePublishAccess.allow(member),
    },
    requestId,
  );
}

// 공개 응답(?all=1 아님)은 익명 방문마다 DB를 세 번 읽지 않도록 60초 동안 이 인스턴스 메모리에 둔다.
// 이 인스턴스에서 공개·되돌리면 바로 비운다(getLiveVersion).
// ponytail: 인스턴스별 메모라 다른 Cloud Run 인스턴스는 공개 후 최대 60초 옛 내용을 보여 줄 수 있다.
const MEMO_MS = 60_000;
let memo: { at: number; version: number; body: Promise<ReturnType<typeof successBody>> } | null = null;
const PUBLIC_CACHE = "public, s-maxage=60, stale-while-revalidate=300";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  if (req.nextUrl.searchParams.get("all") === "1") {
    try {
      const member = await getAuthenticatedMember(req);
      if (!siteEditAccess.allow(member)) throw new ApiError("FORBIDDEN", siteEditAccess.message);
      return NextResponse.json(await editorBody(member, requestId), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      if (error instanceof ApiError) return NextResponse.json(errorBody(error, requestId), { status: error.status });
      throw error;
    }
  }
  if (req.nextUrl.searchParams.get("draft") === "1")
    return NextResponse.json(await publicBody(requestId, true), { headers: { "Cache-Control": "no-store" } });
  let current = memo;
  if (!current || Date.now() - current.at > MEMO_MS || current.version !== getLiveVersion()) {
    const fresh = { at: Date.now(), version: getLiveVersion(), body: publicBody(requestId) };
    memo = current = fresh;
    // 실패한 응답은 메모하지 않는다.
    fresh.body.catch(() => {
      if (memo === fresh) memo = null;
    });
  }
  return NextResponse.json(await current.body, { headers: { "Cache-Control": PUBLIC_CACHE } });
}

export const PUT = withApiHandler(
  async (req, { member, requestId }) => {
    const { content, publicProjects } = await parseBody(
      req,
      z.object({ content: z.record(z.string(), z.unknown()), publicProjects: z.array(publicProjectSchema).optional() }),
    );
    if (JSON.stringify({ content, publicProjects }).length > 2_000_000) throw new ApiError("BAD_REQUEST", "내용이 너무 깁니다.");
    // 공개 소개는 바로 공개되므로 승인 권한(관리자·PR 팀장)이 있어야 고친다. PR 팀원은 승인 요청으로 보낸다.
    if (publicProjects && !canReviewProjectRequests(member))
      throw new ApiError("FORBIDDEN", "공개 소개는 관리자와 PR 팀장만 바꿀 수 있습니다. 승인 요청으로 보내 주세요.");
    if (publicProjects) {
      const ids = publicProjects.map((p) => p.notionPageId.replace(/-/g, ""));
      if (new Set(ids).size !== ids.length) throw new ApiError("BAD_REQUEST", "같은 백서에 공개 소개가 두 개 연결돼 있습니다.");
    }
    // 운영 기수(term)는 홈페이지 편집에서 바꾸지 않는다(관리자 회원관리의 '운영 기수 변경'에서 정한다).
    // 보낸 값은 버리고 지금 저장된 값을 그대로 둔다.
    const { term: _sent, ...rest } = content;
    const current = (await loadEditable()).content as { term?: unknown } | null;
    const next: Record<string, unknown> = current?.term === undefined ? rest : { ...rest, term: current.term };
    // 공개 화면(site.js)도 DOMPurify로 거르지만, 저장할 때도 허용한 태그·속성만 남긴다.
    // 공개 소개는 바로 공개, 페이지 글·사진은 초안으로.
    if (publicProjects) await publishProjects(() => publicProjects, actorName(member));
    await saveDraft(sanitizeSiteContent(next) as object, actorName(member));
    return { body: await editorBody(member, requestId) };
  },
  siteEditAccess,
);
