import { prisma } from "@/lib/prisma";
import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getSiteLists, settingsFrom } from "@/pr/site";
import { sanitizeBoards } from "@/pr/sanitize";
import { announcementMeta, faqEntries, memberMeta, projectMeta } from "@/pr/siteMeta";

// GET /api/v1/site/meta?page=member-view|project-view|ANNOUNCEMENT&id=… — ghsnu.com 상세 페이지의 검색용 제목·설명·이미지.
// GET /api/v1/site/meta?page=FAQ — FAQ 페이지 구조화 데이터용 질문·답 목록({ faq: [{ question, answer }] }, id 없음).
// 로그인 없이 누구나. 프론트의 apps/frontend/api/site-page.js가 처음 HTML <head>에 넣는다(src/pr/siteMeta.ts).
// 공개본만 본다. 숨긴 항목·없는 id는 404 — 프론트는 그 페이지를 404로 돌려준다.
export const dynamic = "force-dynamic";

const norm = (id: string) => id.replace(/-/g, "");

export const GET = withPublicApiHandler(async (req, { requestId }) => {
  const page = req.nextUrl.searchParams.get("page");
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (page === "FAQ") {
    const row = await prisma.prSiteContent.findUnique({ where: { key: "home" } });
    const faq = faqEntries(sanitizeBoards((row?.data as { boards?: unknown } | null)?.boards).faq);
    return { body: successBody({ faq }, requestId), headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=86400" } };
  }
  if (!id || !["member-view", "project-view", "ANNOUNCEMENT"].includes(page ?? ""))
    throw new ApiError("VALIDATION_ERROR", "page와 id가 필요합니다.");
  const row = await prisma.prSiteContent.findUnique({ where: { key: "home" } });
  let meta = null;
  if (page === "ANNOUNCEMENT") {
    const item = sanitizeBoards((row?.data as { boards?: unknown } | null)?.boards).announcements.find((a) => a.id === id);
    if (item) meta = announcementMeta(item);
  } else {
    const lists = await getSiteLists(settingsFrom(row?.data));
    if (page === "member-view") {
      const person = lists.people.find((p) => !p.hidden && norm(p.id) === norm(id));
      if (person) meta = memberMeta(person);
    } else {
      const project = lists.projects.find((p) => !p.hidden && norm(p.id) === norm(id));
      if (project) meta = projectMeta(project);
    }
  }
  if (!meta) throw new ApiError("NOT_FOUND", "해당 페이지를 찾을 수 없습니다.");
  return { body: successBody(meta, requestId), headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=86400" } };
});
