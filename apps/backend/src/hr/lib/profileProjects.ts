// 프로젝트 공개 소개가 홈페이지에 처음 나가면(sitePublish.publishProjects), 그 백서 참여인원의 그핵드인 프로필
// Projects 맨 위에 "- 기업 | 한 줄 제목 | 기간" 줄을 붙인다. 프로필 화면은 이 줄을 matchProjectLines로 그 백서에 잇고
// 링크로 그린다(ProfileDetail ProjectsSection) — 그래서 기업명은 백서 제목의 기업명을 그대로 쓴다.
// 이미 그 프로젝트로 이어지는 줄이 있으면 건드리지 않는다.
import { prisma } from "@/lib/prisma";
import { mirrorToNotion } from "./editRequestApproval";
import { dashedId, invalidatePeople } from "./peopleCache";
import { companyName, matchProjectLines, type MatchableProject } from "./projectTextMatch";
import { normalizeId, type PublicProjectRecord } from "./publicProjects";
import { getWhitepaperList } from "./whitepapers";

// 그핵 분기 → 기간: 1Q=1~2월(겨울), 2Q=3~6월, 3Q=7~8월(여름), 4Q=9~12월.
const MONTHS: Record<string, [string, string]> = { "1": ["01", "02"], "2": ["03", "06"], "3": ["07", "08"], "4": ["09", "12"] };

export function projectLine(project: MatchableProject, headline: string): string {
  const match = project.quarter?.match(/^(\d{2})-(\d)Q/);
  const months = match ? MONTHS[match[2]!] : undefined;
  const period = match && months ? `20${match[1]}.${months[0]} ~ 20${match[1]}.${months[1]}` : null;
  return `- ${[companyName(project.title), headline.trim(), period].filter(Boolean).join(" | ")}`;
}

/** 이 사람의 Projects에 그 프로젝트로 이어지는 줄이 없으면 맨 위에 붙인 새 글, 있으면 null. */
export function withProjectLine(
  projectsText: string,
  projects: MatchableProject[],
  personId: string,
  project: MatchableProject,
  headline: string,
): string | null {
  const linked = matchProjectLines(projectsText, projects, personId).some(
    (id) => id && normalizeId(id) === normalizeId(project.notionPageId),
  );
  if (linked) return null;
  const line = projectLine(project, headline);
  // 최신이 맨 위: 새로 공개된 프로젝트는 첫 줄로.
  return projectsText.trim() ? `${line}\n${projectsText.replace(/^\s+|\s+$/g, "")}` : line;
}

export async function addPublishedProjectsToProfiles(records: PublicProjectRecord[]): Promise<void> {
  if (!records.length) return;
  const projects = await getWhitepaperList();
  const mirrors: { id: string; before: string; after: string }[] = [];
  for (const record of records) {
    const project = projects.find((p) => normalizeId(p.notionPageId) === normalizeId(record.notionPageId));
    if (!project) continue; // /pr에서 만든 백서 없는 소개("pr-...")
    for (const member of project.members) {
      const id = dashedId(member.notionPageId);
      const profile = await prisma.profile.findUnique({ where: { notionPageId: id }, select: { projectsText: true } });
      if (!profile) continue;
      const headline = record.headline.join(" ").trim() || project.oneLiner || "";
      const after = withProjectLine(profile.projectsText, projects, member.notionPageId, project, headline);
      if (after === null) continue;
      await prisma.profile.update({ where: { notionPageId: id }, data: { projectsText: after } });
      invalidatePeople(id);
      mirrors.push({ id, before: profile.projectsText, after });
    }
  }
  // Notion 사본은 응답을 기다리게 하지 않고 뒤에서 맞춘다(사람마다 블록을 지우고 다시 쓴다).
  void (async () => {
    for (const m of mirrors)
      await mirrorToNotion(m.id, { structuredFields: {}, freeTextSections: { projects: { before: m.before, after: m.after } } });
  })();
}
