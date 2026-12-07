import { prisma } from "@/lib/prisma";
import { getSiteLists, settingsFrom } from "@/pr/site";
import { buildSitemap } from "@/pr/sitemap";

// GET /api/v1/site/sitemap — ghsnu.com/sitemap.xml(src/pr/sitemap.ts). 로그인 없이 누구나.
// 공개본 설정(숨긴 항목)을 따른다. Notion이 잠깐 안 되면 상위 페이지만이라도 준다.
export async function GET() {
  const row = await prisma.prSiteContent.findUnique({ where: { key: "home" } });
  const lists = await getSiteLists(settingsFrom(row?.data)).catch((error) => {
    console.error("[sitemap] site lists", error);
    return { people: [], projects: [] };
  });
  return new Response(buildSitemap(lists), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
