import { prisma } from "@/lib/prisma";
import { getAllWhitepapers, type WhitepaperSummary } from "@/hr/lib/whitepapers";
import type { ContractStatus, ContractType } from "./contracts";
import { ApiError } from "./errors";

// NUT 프로젝트 패널. 프로젝트는 DH 프로젝트(dh.past_projects) 하나뿐이다 — NUT은 프로젝트를 만들지 않고,
// 계약(금액)과 팀 지원비를 그 프로젝트에 붙는 면으로 잇는다(각각 past_project_id, 프로젝트 하나에 하나씩).
// 반기에 속한 분기의 프로젝트를 보여주고, 금액이 아직 없는 프로젝트는 이름·유형·상태·인원을 채운 초안을 내준다.
// 공급가액은 사람이 적는다 — 자동으로 만들지 않는다.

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

// 백서 분기("25-3Q Side")나 제목에 Side·사이드·"(26.4Q-S)"가 있으면 사이드, 아니면 2·4Q 정규, 1·3Q 방학.
export function contractTypeFor(quarter: number, label: string | null, title: string): ContractType {
  if (/side|사이드/i.test(`${label ?? ""} ${title}`) || /-S\)/.test(title)) return "side";
  return quarter % 2 === 0 ? "regular" : "vacation";
}

// DH 프로젝트 상태 → 계약 상태. 상태를 모르는(과거에 가져온) 프로젝트는 진행으로 둔다.
export function contractStatusFor(status: string | null): ContractStatus {
  return status === "completed" ? "done" : status === "won" ? "signed" : "active";
}

// 법인화(TAX_START 2026-10-11) 전 분기(26-3Q까지)는 개인 계약이 기본이다(contracts.ts personal).
export const personalByDefault = (year: number, quarter: number) => year * 10 + quarter <= 20263;

// 팀 지원비의 학기 칸: 1·3Q 방학, 2·4Q 정규(사이드도 분기로 가른다).
export const teamTermFor = (quarter: number) => (quarter % 2 === 0 ? "regular" : "summer");

// 금액(계약)은 프로젝트에 붙는다: 새로 만들 때 프로젝트가 꼭 있어야 하고, 이은 뒤엔 풀 수 없다(다른 프로젝트로 옮기기만).
// undefined는 '그대로'라서 연결 전 예전 행도 금액은 고칠 수 있다.
export function assertContractProject(isNew: boolean, pastProjectId: string | null | undefined) {
  if (isNew && !pastProjectId)
    throw new ApiError("BAD_REQUEST", "프로젝트를 먼저 고르세요. 금액은 프로젝트에만 적을 수 있습니다.");
  if (!isNew && pastProjectId === null)
    throw new ApiError("BAD_REQUEST", "프로젝트 연결은 풀 수 없습니다. 다른 프로젝트를 고르세요.");
}

// 팀 지원비는 프로젝트 팀만 프로젝트에 잇는다. 운영팀은 그냥 팀이다.
export function assertTeamProject(scope: "project" | "team", pastProjectId: string | null | undefined) {
  if (scope === "team" && pastProjectId)
    throw new ApiError("BAD_REQUEST", "운영팀 지원비는 프로젝트에 잇지 않습니다.");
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

// 프로젝트마다 이은 금액(계약)·팀 지원비. 금액이 없으면 초안(draft)을, 팀 지원비가 없으면 팀 초안을 낸다.
export function suggestions(
  projects: PeriodProject[],
  contracts: Array<{ id: string; pastProjectId: string | null }>,
  teams: Array<{ id: string; pastProjectId: string | null }> = [],
) {
  const byProject = (rows: Array<{ id: string; pastProjectId: string | null }>) =>
    new Map(rows.filter((row) => row.pastProjectId).map((row) => [row.pastProjectId!, row.id]));
  const linked = byProject(contracts);
  const linkedTeams = byProject(teams);
  return projects.map((project) => {
    const contractId = linked.get(project.id) ?? null;
    // 프로젝트는 기업마다 분기에 하나라 기업 이름이 곧 프로젝트 이름이다(분기·유형은 칩으로).
    const name = project.company;
    return {
      ...project,
      label: project.quarterLabel ?? quarterLabel(project.year, project.quarter),
      contractId,
      teamId: linkedTeams.get(project.id) ?? null,
      // '이 프로젝트 팀 지원비 만들기'의 이름·학기 칸.
      team: { name, term: teamTermFor(project.quarter) },
      draft: contractId
        ? null
        : {
            name,
            type: contractTypeFor(project.quarter, project.quarterLabel, project.title),
            status: contractStatusFor(project.status),
            memberCount: project.memberCount,
            personal: personalByDefault(project.year, project.quarter),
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
  // 프로젝트 행과 백서 목록은 서로 기다릴 필요가 없어 함께 읽는다(프로젝트 탭이 늦게 뜨던 원인 하나).
  const [rows, whitepapers] = await Promise.all([
    quarters.length
      ? prisma.pastProject.findMany({
          where: { OR: quarters },
          include: { company: { select: { name: true } } },
          orderBy: [{ quarter: "asc" }, { title: "asc" }],
        })
      : Promise.resolve([]),
    // 백서 목록은 캐시를 읽는다. Notion이 안 되면 분기 표기·인원 없이 보여준다.
    // 무산 프로젝트도 프로젝트 상세(예산 현황)가 찾을 수 있게 전체 목록을 쓴다. 프로젝트 탭은 화면에서 뺀다.
    getAllWhitepapers().catch((error) => {
      console.error("[nut] 백서 목록을 읽지 못했습니다", error);
      return [];
    }),
  ]);
  const projects = enrich(
    rows.map((row) => ({ ...row, year: row.year!, quarter: row.quarter! })),
    whitepapers,
  );
  const where = { pastProjectId: { in: projects.map((project) => project.id) } };
  const select = { id: true, pastProjectId: true } as const;
  const [contracts, teams] = await Promise.all([
    prisma.nutProjectContract.findMany({ where, select }),
    prisma.nutAccountingSummary.findMany({ where, select }),
  ]);
  return suggestions(projects, contracts, teams);
}

// 이을 프로젝트가 실제로 있는지(금액·팀 지원비 저장 때).
export async function assertProjectExists(db: Pick<typeof prisma, "pastProject">, pastProjectId: string) {
  if (!(await db.pastProject.findUnique({ where: { id: pastProjectId }, select: { id: true } })))
    throw new ApiError("BAD_REQUEST", "그 프로젝트를 찾지 못했습니다. 프로젝트 탭에서 먼저 만드세요.");
}
