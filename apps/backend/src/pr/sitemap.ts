// ghsnu.com/sitemap.xml — 상위 페이지 12개에 더해 멤버·프로젝트 상세 페이지까지 검색엔진에 알린다.
// 상세 페이지는 /pr에서 숨기거나 새로 생길 때마다 바뀌므로 정적 파일 대신 여기서 그때그때 만든다.
// 프론트(apps/frontend/vercel.json)가 /sitemap.xml을 이 API로 넘긴다. 주소 형태는 각 페이지의 canonical과 같다.
const ORIGIN = "https://ghsnu.com";
export const SITEMAP_PAGES = [
  "/", "/INTRODUCTION", "/GREETINGS", "/EDUCATION", "/PROJECT", "/INDUSTRIAL-COLLABORATION",
  "/NETWORKING", "/MEMBERS", "/ALUMNI-MESSAGE", "/PROCESS", "/ANNOUNCEMENT", "/FAQ",
];

const escapeXml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

export function buildSitemap(lists: { people: { id: string; hidden: boolean }[]; projects: { id: string; hidden: boolean }[] }) {
  const paths = [
    ...SITEMAP_PAGES,
    ...lists.projects.filter((p) => !p.hidden).map((p) => `/project-view?id=${encodeURIComponent(p.id)}`),
    ...lists.people.filter((p) => !p.hidden).map((p) => `/member-view?id=${encodeURIComponent(p.id)}`),
  ];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map((path) => `  <url><loc>${escapeXml(ORIGIN + path)}</loc></url>\n`).join("") +
    "</urlset>\n"
  );
}
