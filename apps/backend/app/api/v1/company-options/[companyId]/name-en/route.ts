import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { loadPublicProjects, publicProjectLookup } from "@/hr/lib/publicProjects";
import { prisma } from "@/lib/prisma";

// GET /api/v1/company-options/:companyId/name-en — 프로젝트 만들기 폼의 영문명 기본값.
// 적어 둔 영문명, 없으면 이 기업의 공개 소개에 쓴 영문명. 둘 다 없으면 null.
export const GET = withListupApiHandler<{ companyId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  const company = await prisma.company.findUnique({
    where: { id: params.companyId },
    select: { nameEn: true, pastProjects: { select: { notionPageId: true }, orderBy: [{ year: "desc" }, { quarter: "desc" }] } },
  });
  if (!company || company.nameEn) return { body: { data: company?.nameEn ?? null } };
  const publicProject = publicProjectLookup(await loadPublicProjects());
  const nameEn = company.pastProjects.map((p) => p.notionPageId && publicProject(p.notionPageId)?.nameEn).find(Boolean);
  return { body: { data: nameEn || null } };
});
