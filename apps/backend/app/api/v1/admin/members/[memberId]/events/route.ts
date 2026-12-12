import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { prisma } from "@/lib/prisma";
import { getWhitepaperList } from "@/hr/lib/whitepapers";

const PAGE = 200;
const DETAIL = /^\/(hr\/people|dh\/projects)\/([^/?#]+)/;
const bare = (id: string) => id.replace(/-/g, "");

// 상세 페이지 주소의 노션 id → 사람 이름·프로젝트 제목. 못 찾으면 빠진다.
async function detailTitles(paths: string[]): Promise<Map<string, string>> {
  const ids = { "hr/people": new Set<string>(), "dh/projects": new Set<string>() };
  for (const path of paths) {
    const m = DETAIL.exec(path);
    if (m) ids[m[1] as keyof typeof ids].add(bare(m[2]!));
  }
  const titles = new Map<string, string>();
  if (ids["hr/people"].size) {
    const people = await prisma.peopleDirectory.findMany({ select: { notionPageId: true, name: true } });
    for (const p of people) if (ids["hr/people"].has(bare(p.notionPageId))) titles.set(bare(p.notionPageId), `${p.name} 프로필`);
  }
  if (ids["dh/projects"].size) {
    for (const w of await getWhitepaperList()) {
      if (ids["dh/projects"].has(bare(w.notionPageId))) titles.set(bare(w.notionPageId), w.title);
    }
  }
  return titles;
}

// GET /api/v1/admin/members/:memberId/events?before=<ISO> — 그 회원의 활동 기록, 최신순. 마스터만.
export const GET = withApiHandler<{ memberId: string }>(async (req, { member, requestId, params }) => {
  if (!member.master) throw new ApiError("FORBIDDEN", "마스터 계정만 볼 수 있습니다.");

  const before = new URL(req.url).searchParams.get("before");
  const beforeAt = before ? new Date(before) : null;
  if (beforeAt && Number.isNaN(beforeAt.getTime())) throw new ApiError("VALIDATION_ERROR", "before 형식이 맞지 않습니다.");

  const rows = await prisma.memberEvent.findMany({
    where: { memberId: params.memberId, ...(beforeAt ? { at: { lt: beforeAt } } : {}) },
    orderBy: { at: "desc" },
    take: PAGE + 1,
    select: { id: true, type: true, path: true, label: true, at: true },
  });
  const page = rows.slice(0, PAGE);
  const titles = await detailTitles(page.filter((e) => e.type === "page_view").map((e) => e.path));
  const titleOf = (path: string) => {
    const m = DETAIL.exec(path);
    return (m && titles.get(bare(m[2]!))) ?? null;
  };
  return {
    body: successBody(
      {
        items: page.map((e) => ({ ...e, title: e.type === "page_view" ? titleOf(e.path) : null, at: e.at.toISOString() })),
        nextBefore: rows.length > PAGE ? page[page.length - 1]!.at.toISOString() : null,
      },
      requestId,
    ),
  };
});
