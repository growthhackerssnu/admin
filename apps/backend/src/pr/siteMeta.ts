import type { SitePerson, SiteProject } from "@/pr/site";

// ghsnu.com 상세 페이지(멤버·프로젝트·공지 글)의 검색용 제목·설명·대표 이미지.
// 상세 페이지는 HTML 틀 하나를 ?id로 나눠 쓰므로, 프론트(apps/frontend/api/site-page.js)가 이 값을 받아
// 처음 HTML의 <head>에 넣는다 — 검색엔진이 JS를 돌리기 전에 보는 값이다.
// 화면에서 다른 글로 옮겨 갈 때는 site.js(setPageMeta)가 같은 규칙으로 다시 바꾼다. 문구를 바꾸면 둘 다 바꾼다.
export const SITE_NAME = "서울대학교 Growth Hackers";
export type SiteMeta = { title: string; description: string; image: string | null; path: string };
export type Announcement = { id: string; title: string; date: string; html: string };

export function clip(text: string, max: number) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1).trim() + "…" : flat;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };
export function textFromHtml(html: string) {
  return String(html || "")
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e]!);
}

// 화면 이름표처럼 "서울대학교 지리학과 21" 다음에 나머지 학과(site.js departmentLines).
export function departmentLines(person: Pick<SitePerson, "department" | "studentId">) {
  const depts = person.department.slice();
  const id = person.studentId == null ? "" : " " + String(person.studentId).padStart(2, "0");
  if (!depts.length) return id ? [`서울대학교${id}학번`] : [];
  depts[0] = `서울대학교 ${depts[0]}${id}`;
  return depts;
}

// "홍길동 | 서울대학교 Growth Hackers 19대 PR팀장" / "… 19기 PR팀". 직책(회장·부회장·총무·팀장 등)이 있으면 "N대 직책"(화면 이름표와 같다),
// 없으면 "N기 소속팀", 둘 다 없으면 기수까지.
export function memberMeta(person: SitePerson): SiteMeta {
  const affiliation = person.position
    ? `${SITE_NAME} ${person.cohort}대 ${person.position}`
    : `${SITE_NAME} ${person.cohort}기${person.teams.length ? " " + person.teams.join("·") : ""}`;
  const depts = departmentLines(person);
  return {
    title: `${person.name} | ${affiliation}`,
    description: clip(`${affiliation} ${person.name}.${depts.length ? " " + depts.join(", ") + "." : ""}`, 150),
    image: person.photo,
    path: `/member-view?id=${encodeURIComponent(person.id)}`,
  };
}

// "코인원 프로젝트 · 한 줄 소개 | 서울대학교 Growth Hackers". 라벨 "26-2Q | 코인원"의 뒷부분이 기업명.
export function projectMeta(project: SiteProject): SiteMeta {
  const parts = project.title.split("|");
  const company = (parts[1] ?? parts[0]!).trim();
  const firstText = project.blocks.find((b) => b.type === "text" && b.text);
  return {
    title: `${company} 프로젝트${project.headline ? " · " + project.headline : ""} | ${SITE_NAME}`,
    description: clip(
      (project.headline ? project.headline + ". " : "") + (firstText && firstText.type === "text" ? firstText.text : ""),
      150,
    ),
    image: project.thumbnailUrl,
    path: `/project-view?id=${encodeURIComponent(project.id)}`,
  };
}

export function announcementMeta(item: Announcement): SiteMeta {
  return {
    title: `${item.title} | ${SITE_NAME}`,
    description: clip(textFromHtml(item.html), 150),
    image: null,
    path: `/ANNOUNCEMENT?id=${encodeURIComponent(item.id)}`,
  };
}
