import { prisma } from "@/lib/prisma";
import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getSitePersonDetail, settingsFrom } from "@/pr/site";

// GET /api/v1/site/people/:notionPageId — 홈페이지 멤버 상세(/site/member-view.html). 로그인 없이 누구나.
// 홈페이지 목록에 보이는 사람만, 공개해도 되는 칸만 준다(src/pr/site.ts).
export const GET = withPublicApiHandler<{ notionPageId: string }>(async (_req, { params, requestId }) => {
  const row = await prisma.prSiteContent.findUnique({ where: { key: "home" } });
  const person = await getSitePersonDetail(params.notionPageId, settingsFrom(row?.data));
  if (!person) throw new ApiError("NOT_FOUND", "해당 멤버를 찾을 수 없습니다.");
  return { body: successBody(person, requestId), headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } };
});
