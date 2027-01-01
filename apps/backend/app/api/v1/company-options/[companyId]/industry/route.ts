import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { getAllWhitepapers } from "@/hr/lib/whitepapers";
import { prisma } from "@/lib/prisma";

// GET /api/v1/company-options/:companyId/industry — 프로젝트 만들기 폼의 산업 분류 기본값.
// 산업 분류는 Notion 기업 페이지의 값이고 프로젝트는 rollup으로 본다. 그래서 이 기업의 아무 프로젝트에서나
// 읽으면 된다(백서 목록 캐시 — Notion을 새로 부르지 않는다). 함께한 적 없는 기업이면 빈 배열.
export const GET = withListupApiHandler<{ companyId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  const [rows, whitepapers] = await Promise.all([
    prisma.pastProject.findMany({
      where: { companyId: params.companyId },
      select: { notionPageId: true, industryCategory: true },
      orderBy: { createdAt: "desc" },
    }),
    getAllWhitepapers(),
  ]);
  const key = (id: string) => id.replace(/-/g, "");
  const ids = new Set(rows.flatMap((row) => (row.notionPageId ? [key(row.notionPageId)] : [])));
  const fromNotion = whitepapers.find((w) => ids.has(key(w.notionPageId)) && w.industry.length)?.industry;
  const fromDb = rows.find((row) => row.industryCategory)?.industryCategory?.split(", ");
  return { body: { data: fromNotion ?? fromDb ?? [] } };
});
