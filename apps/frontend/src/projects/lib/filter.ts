import type { Project } from "../api";

export interface ProjectFilters {
  search: string;
  quarters: string[];
  technologies: string[];
  mineOnly: boolean;
}

// 검색어는 제목(기업명)·한줄설명·홈페이지 제목·산업·기술·참여자 이름 중 하나에만 걸려도 통과한다.
// 공백은 무시한다(디렉토리 이름 검색과 같은 규칙). 필터는 항목 안에선 OR, 항목끼리는 AND.
export function matchesProject(
  project: Project,
  { search, quarters, technologies, mineOnly }: ProjectFilters,
): boolean {
  if (mineOnly && !project.isMine) return false;
  if (quarters.length > 0 && !quarters.includes(project.quarter ?? "")) {
    return false;
  }
  if (
    technologies.length > 0 &&
    !project.technology.some((t) => technologies.includes(t))
  ) {
    return false;
  }
  const query = normalize(search);
  if (!query) return true;
  return [
    project.title,
    project.oneLiner ?? "",
    project.publicTitle ?? "",
    ...project.industry,
    ...project.technology,
    ...project.members.map((m) => m.name),
  ].some((text) => normalize(text).includes(query));
}

function normalize(text: string) {
  return text.replace(/\s+/g, "").toLowerCase();
}

export interface QuarterGroup {
  quarter: string | null;
  label: string;
  projects: Project[];
}

// 사이드 프로젝트: Notion 제목 끝이 "(26.4Q-S)"처럼 -S로 끝난다(autoPageName·서버 projectPageName과 같은 규칙).
export const isSideProject = (p: Pick<Project, "title">) => /-S\)\s*$/i.test(p.title);

// 목록을 분기별로 묶는다. 서버가 최신 분기순으로 주므로 등장 순서를 그대로 쓰고,
// 분기가 없는 프로젝트는 맨 뒤 "분기 미정"으로 모은다. 분기 안에서는 정규 프로젝트 먼저, 사이드는 뒤로(각각 원래 순서).
export function groupByQuarter(projects: Project[]): QuarterGroup[] {
  const groups = new Map<string | null, Project[]>();
  for (const p of projects) {
    const list = groups.get(p.quarter) ?? [];
    list.push(p);
    groups.set(p.quarter, list);
  }
  return [...groups]
    .sort(([a], [b]) => Number(a === null) - Number(b === null))
    .map(([quarter, list]) => ({
      quarter,
      label: quarterLabel(quarter),
      projects: [...list].sort((x, y) => Number(isSideProject(x)) - Number(isSideProject(y))),
    }));
}

// "25-2Q" → "2025년 2분기"
export function quarterLabel(quarter: string | null): string {
  if (!quarter) return "분기 미정";
  const match = quarter.match(/^(\d{2})-(\d)Q/);
  return match ? `20${match[1]}년 ${match[2]}분기` : quarter;
}
