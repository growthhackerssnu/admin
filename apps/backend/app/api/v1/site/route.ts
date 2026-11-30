import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { getAuthenticatedMember } from "@/nut/lib/auth";
import { ApiError, errorBody, successBody } from "@/nut/lib/errors";
import { parseBody } from "@/nut/lib/respond";
import { publicProjectSchema, savePublicProjects } from "@/hr/lib/publicProjects";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { sanitizeSiteContent } from "@/pr/sanitize";
import { getSiteLists, settingsFrom, siteEditAccess } from "@/pr/site";

// PR팀 홈페이지(/site — ghsnu.com 복제본, apps/frontend/public/site). 보기는 로그인 없이 누구나,
// 저장은 admin과 PR팀만(siteEditAccess). content는 /pr에서 고친 블록 HTML과 숨길 항목뿐이고,
// 저장한 적이 없으면 null이다(복제본 그대로).
// 프로젝트(공개 소개만, 백서 아님)·멤버(그핵드인)·회장단(운영 기수의 회장·부회장 — 인사말·연락처)은 저장하지 않고 그때그때 읽는다(src/pr/site.ts).
// ?all=1(편집 탭)은 로그인한 admin·acting에게만 숨긴 항목, 공개 소개 원본, 연결할 백서 목록(제목만)까지 준다.
const KEY = "home";

async function body(all: boolean, requestId: string) {
  const row = await prisma.prSiteContent.findUnique({ where: { key: KEY } });
  const settings = settingsFrom(row?.data);
  // Notion이 잠깐 안 돼도 홈페이지 글은 보여준다.
  const lists = await getSiteLists(settings).catch((error) => {
    console.error(`[${requestId}] site lists`, error);
    return { records: [], projects: [], people: [], leaders: null, stats: null };
  });
  const whitepapers = all
    ? await getWhitepaperList()
        .then((list) => list.map((w) => ({ id: w.notionPageId, title: w.title, quarter: w.quarter })))
        .catch(() => [])
    : undefined;
  return successBody(
    {
      content: row?.data ?? null,
      updatedAt: row?.updatedAt ?? null,
      projects: all ? lists.projects : lists.projects.filter((p) => !p.hidden),
      people: all ? lists.people : lists.people.filter((p) => !p.hidden),
      leaders: lists.leaders,
      stats: lists.stats,
      ...(all ? { publicProjects: lists.records, whitepapers } : {}),
    },
    requestId,
  );
}

// 공개 응답(?all=1 아님)은 익명 방문마다 DB를 세 번 읽지 않도록 60초 동안 이 인스턴스 메모리에 둔다.
// 이 인스턴스에서 저장하면 바로 비운다. /pr 편집 탭은 ?all=1(로그인)이라 메모를 거치지 않는다.
// ponytail: 인스턴스별 메모라 다른 Cloud Run 인스턴스는 저장 후 최대 60초 옛 내용을 보여 줄 수 있다.
const MEMO_MS = 60_000;
let memo: { at: number; body: Promise<ReturnType<typeof successBody>> } | null = null;
const PUBLIC_CACHE = "public, s-maxage=60, stale-while-revalidate=300";

export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  const all = req.nextUrl.searchParams.get("all") === "1";
  if (all) {
    try {
      await getAuthenticatedMember(req);
    } catch (error) {
      if (error instanceof ApiError) return NextResponse.json(errorBody(error, requestId), { status: error.status });
      throw error;
    }
  }
  if (all) return NextResponse.json(await body(true, requestId), { headers: { "Cache-Control": "private, no-store" } });
  let current = memo;
  if (!current || Date.now() - current.at > MEMO_MS) {
    const fresh = { at: Date.now(), body: body(false, requestId) };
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
    if (publicProjects) {
      const ids = publicProjects.map((p) => p.notionPageId.replace(/-/g, ""));
      if (new Set(ids).size !== ids.length) throw new ApiError("BAD_REQUEST", "같은 백서에 공개 소개가 두 개 연결돼 있습니다.");
      await savePublicProjects(publicProjects, member.displayName);
    }
    // 공개 화면(site.js)도 DOMPurify로 거르지만, 저장할 때도 허용한 태그·속성만 남긴다.
    const data = sanitizeSiteContent(content) as object;
    await prisma.prSiteContent.upsert({
      where: { key: KEY },
      update: { data, updatedBy: member.displayName },
      create: { key: KEY, data, updatedBy: member.displayName },
    });
    memo = null;
    return { body: await body(true, requestId) };
  },
  siteEditAccess,
);
