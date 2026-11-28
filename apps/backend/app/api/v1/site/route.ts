import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { getAuthenticatedMember } from "@/nut/lib/auth";
import { ApiError, errorBody, successBody } from "@/nut/lib/errors";
import { parseBody } from "@/nut/lib/respond";
import { savePublicProjects } from "@/hr/lib/publicProjects";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { getSiteLists, settingsFrom } from "@/pr/site";

// PR팀 홈페이지(/site — ghsnu.com 복제본, apps/frontend/public/site). 보기는 로그인 없이 누구나,
// 저장은 admin·acting(alumni는 인증에서 막힌다). content는 /pr에서 고친 블록 HTML과 숨길 항목뿐이고,
// 저장한 적이 없으면 null이다(복제본 그대로).
// 프로젝트(공개 소개만, 백서 아님)·멤버(그핵드인)는 저장하지 않고 그때그때 읽는다(src/pr/site.ts).
// ?all=1(편집 탭)은 로그인한 admin·acting에게만 숨긴 항목, 공개 소개 원본, 연결할 백서 목록(제목만)까지 준다.
const KEY = "home";

async function body(all: boolean, requestId: string) {
  const row = await prisma.prSiteContent.findUnique({ where: { key: KEY } });
  const settings = settingsFrom(row?.data);
  // Notion이 잠깐 안 돼도 홈페이지 글은 보여준다.
  const lists = await getSiteLists(settings).catch((error) => {
    console.error(`[${requestId}] site lists`, error);
    return { records: [], projects: [], people: [] };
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
      ...(all ? { publicProjects: lists.records, whitepapers } : {}),
    },
    requestId,
  );
}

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
  return NextResponse.json(await body(all, requestId));
}

// 프로젝트 공개 소개 한 건(publicProjects.ts의 PublicProjectRecord). notionPageId는 연결한 백서 ID
// (없으면 화면이 만든 "pr-..." ID — 프로젝트 앱에는 안 붙는다).
const publicBlock = z.union([
  z.object({ type: z.literal("heading"), text: z.string() }),
  z.object({ type: z.literal("text"), text: z.string(), bold: z.literal(true).optional(), list: z.literal(true).optional(), quote: z.literal(true).optional() }),
  z.object({ type: z.literal("image"), url: z.string() }),
]);
const publicProject = z.object({
  notionPageId: z.string().min(1),
  sourceUrl: z.string(),
  label: z.string().min(1, "프로젝트 이름(라벨)을 적어 주세요."),
  nameKo: z.string().nullable(),
  nameEn: z.string().nullable(),
  headline: z.array(z.string()),
  thumbnailUrl: z.string().nullable(),
  blocks: z.array(publicBlock),
});

export const PUT = withApiHandler(
  async (req, { member, requestId }) => {
    const { content, publicProjects } = await parseBody(
      req,
      z.object({ content: z.record(z.string(), z.unknown()), publicProjects: z.array(publicProject).optional() }),
    );
    if (JSON.stringify({ content, publicProjects }).length > 2_000_000) throw new ApiError("BAD_REQUEST", "내용이 너무 깁니다.");
    if (publicProjects) {
      const ids = publicProjects.map((p) => p.notionPageId.replace(/-/g, ""));
      if (new Set(ids).size !== ids.length) throw new ApiError("BAD_REQUEST", "같은 백서에 공개 소개가 두 개 연결돼 있습니다.");
      await savePublicProjects(publicProjects, member.displayName);
    }
    const data = content as object;
    await prisma.prSiteContent.upsert({
      where: { key: KEY },
      update: { data, updatedBy: member.displayName },
      create: { key: KEY, data, updatedBy: member.displayName },
    });
    return { body: await body(true, requestId) };
  },
  { allow: () => true, message: "" },
);
