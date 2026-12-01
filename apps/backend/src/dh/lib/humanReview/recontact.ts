import { prisma } from "@/lib/prisma";
import { isRecontactCandidate, type PipelineProject } from "./pipeline";

/**
 * 재수주 후보 기업 id(기업 단계 보드의 "재수주 후보"와 같은 규칙 isRecontactCandidate).
 * 기업 목록의 프로젝트 이력 필터 "재수주 후보"와 그 숫자에 쓴다.
 * ponytail: 프로젝트가 있는 기업(수백 곳)만 읽어 메모리에서 거른다. 수천 곳이 되면 분기 계산을 SQL로 옮긴다.
 */
export async function recontactCompanyIds(now = new Date()): Promise<string[]> {
  const projects = await prisma.pastProject.findMany({ select: { companyId: true, status: true, year: true, quarter: true } });
  if (!projects.length) return [];
  const byCompany = new Map<string, PipelineProject[]>();
  for (const p of projects) byCompany.set(p.companyId, [...(byCompany.get(p.companyId) ?? []), p]);
  const sends = await prisma.$queryRaw<{ company_id: string; sent_at: Date }[]>`
    SELECT o.company_id, MAX(s.sent_at) AS sent_at
    FROM "dh"."outreaches" o JOIN "dh"."sent_messages" s ON s.outreach_id = o.id
    WHERE o.company_id = ANY(${[...byCompany.keys()]})
    GROUP BY o.company_id`;
  const lastSent = new Map(sends.map((r) => [r.company_id, r.sent_at]));
  return [...byCompany].flatMap(([id, own]) => {
    const at = lastSent.get(id);
    const input = { lastSend: at ? { at, outcome: null } : null, projects: own, lastActivityAt: null, override: null };
    return isRecontactCandidate(input, now) ? [id] : [];
  });
}

/** 기업 목록 도구 줄에 쓰는 값: 재수주 후보 id·숫자와 산업 필터 선택지(프로젝트의 산업 분류). */
export async function companyListMeta() {
  const [recontactIds, industryRows] = await Promise.all([
    recontactCompanyIds(),
    prisma.$queryRaw<{ industry: string }[]>`
      SELECT DISTINCT industry_category AS industry FROM "dh"."past_projects" WHERE industry_category IS NOT NULL AND industry_category <> ''`,
  ]);
  return {
    recontactIds,
    meta: { recontactCount: recontactIds.length, industries: industryRows.map((r) => r.industry).sort((a, b) => a.localeCompare(b, "ko")) },
  };
}
