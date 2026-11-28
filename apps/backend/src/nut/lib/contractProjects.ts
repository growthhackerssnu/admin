import { prisma } from "@/lib/prisma";
import { getWhitepaperList, type WhitepaperSummary } from "@/hr/lib/whitepapers";
import type { ContractStatus, ContractType } from "./contracts";

// 반기 프로젝트 → 계약 제안. 반기에 속한 분기의 DH 프로젝트(dh.past_projects)를 보여주고,
// 계약이 없는 프로젝트는 이름·유형·상태·인원을 채운 계약 초안을 내준다. 공급가액은 사람이 적는다.
// 자동으로 계약을 만들지 않는다 — 화면에서 '계약으로 추가'를 눌러야 생긴다.

// 학회 분기: 1Q 1–2월(겨울방학), 2Q 3–6월(1학기), 3Q 7–8월(여름방학), 4Q 9–12월(2학기). 분기가 시작하는 달.
const QUARTER_START = [1, 3, 7, 9];

// 반기에 속한 분기: 분기 첫 달이 반기 안에 있으면 그 반기 것이다(2026 하반기 7–12월 → 26-3Q, 26-4Q).
export function periodQuarters(start: string, end: string) {
  const quarters: Array<{ year: number; quarter: number }> = [];
  for (let year = Number(start.slice(0, 4)); year <= Number(end.slice(0, 4)); year++)
    QUARTER_START.forEach((month, index) => {
      const first = `${year}-${String(month).padStart(2, "0")}-01`;
      if (first >= start && first <= end) quarters.push({ year, quarter: index + 1 });
    });
  return quarters;
}

export const quarterLabel = (year: number, quarter: number) => `${String(year % 100).padStart(2, "0")}-${quarter}Q`;

// 백서 분기("25-3Q Side")나 제목에 Side·사이드가 있으면 사이드, 아니면 2·4Q 정규, 1·3Q 방학.
export function contractTypeFor(quarter: number, label: string | null, title: string): ContractType {
  if (/side|사이드/i.test(`${label ?? ""} ${title}`)) return "side";
  return quarter % 2 === 0 ? "regular" : "vacation";
}

// DH 프로젝트 상태 → 계약 상태. 상태를 모르는(과거에 가져온) 프로젝트는 진행으로 둔다.
export function contractStatusFor(status: string | null): ContractStatus {
  return status === "completed" ? "done" : status === "won" ? "signed" : "active";
}

export type PeriodProject = {
  id: string;
  notionPageId: string | null;
  title: string;
  company: string;
  year: number;
  quarter: number;
  status: string | null;
  // 백서의 분기 표기("26-3Q Side"). 백서가 없으면 null.
  quarterLabel: string | null;
  memberCount: number | null;
};

const notionKey = (id: string) => id.replace(/-/g, "");

// 백서(Notion)에서 분기 표기와 참여 인원을 붙인다.
export function enrich(
  projects: Array<{ id: string; notionPageId: string | null; title: string; year: number; quarter: number; status: string | null; company: { name: string } }>,
  whitepapers: Pick<WhitepaperSummary, "notionPageId" | "quarter" | "members">[],
): PeriodProject[] {
  const byPage = new Map(whitepapers.map((paper) => [notionKey(paper.notionPageId), paper]));
  return projects.map((project) => {
    const paper = project.notionPageId ? byPage.get(notionKey(project.notionPageId)) : undefined;
    return {
      id: project.id,
      notionPageId: project.notionPageId,
      title: project.title,
      company: project.company.name,
      year: project.year,
      quarter: project.quarter,
      status: project.status,
      quarterLabel: paper?.quarter ?? null,
      memberCount: paper?.members.length || null,
    };
  });
}

// 프로젝트마다 이은 계약(있으면)과 계약 초안. 이은 계약이 있는 프로젝트는 다시 권하지 않는다(draft 없음).
export function suggestions(projects: PeriodProject[], contracts: Array<{ id: string; pastProjectId: string | null }>) {
  const linked = new Map(contracts.filter((row) => row.pastProjectId).map((row) => [row.pastProjectId!, row.id]));
  return projects.map((project) => {
    const contractId = linked.get(project.id) ?? null;
    return {
      ...project,
      label: project.quarterLabel ?? quarterLabel(project.year, project.quarter),
      contractId,
      draft: contractId
        ? null
        : {
            name: `${project.company} · ${project.title}`,
            type: contractTypeFor(project.quarter, project.quarterLabel, project.title),
            status: contractStatusFor(project.status),
            memberCount: project.memberCount,
            pastProjectId: project.id,
          },
    };
  });
}

export type ProjectSuggestion = ReturnType<typeof suggestions>[number];

// ---------- DB ----------

export async function periodProjects(periodId: string) {
  const period = await prisma.nutFinancePeriod.findUniqueOrThrow({ where: { id: periodId } });
  const quarters = periodQuarters(
    period.periodStart.toISOString().slice(0, 10),
    period.periodEnd.toISOString().slice(0, 10),
  );
  const rows = quarters.length
    ? await prisma.pastProject.findMany({
        where: { OR: quarters },
        include: { company: { select: { name: true } } },
        orderBy: [{ quarter: "asc" }, { title: "asc" }],
      })
    : [];
  // 백서 목록은 캐시를 읽는다. Notion이 안 되면 분기 표기·인원 없이 보여준다.
  const whitepapers = await getWhitepaperList().catch((error) => {
    console.error("[nut] 백서 목록을 읽지 못했습니다", error);
    return [];
  });
  const projects = enrich(
    rows.map((row) => ({ ...row, year: row.year!, quarter: row.quarter! })),
    whitepapers,
  );
  const contracts = await prisma.nutProjectContract.findMany({
    where: { pastProjectId: { in: projects.map((project) => project.id) } },
    select: { id: true, pastProjectId: true },
  });
  return suggestions(projects, contracts);
}

// '모두 추가': 고른 프로젝트 중 계약이 없는 것만 초안대로 만든다. 공급가액은 0 — 화면이 '공급가액 입력'을 띄운다.
export async function addProjectContracts(periodId: string, projectIds: string[]) {
  const wanted = new Set(projectIds);
  const drafts = (await periodProjects(periodId)).flatMap((project) =>
    project.draft && wanted.has(project.id) ? [project.draft] : [],
  );
  await prisma.nutProjectContract.createMany({
    data: drafts.map((draft) => ({
      id: `contract-${crypto.randomUUID()}`,
      periodId,
      ...draft,
      supplyAmount: BigInt(0),
    })),
    skipDuplicates: true,
  });
  return drafts.length;
}
