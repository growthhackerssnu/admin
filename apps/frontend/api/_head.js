// ghsnu.com 상세 페이지(멤버·프로젝트·공지 글)의 <head>에 검색용 제목·설명·대표 주소·OG를 넣는다.
// 상세 페이지는 HTML 틀 하나를 ?id로 나눠 쓰므로, 예전엔 site.js가 화면을 그린 뒤에야 제목이 바뀌었다.
// 검색엔진·링크 미리보기(카카오톡 등)가 처음 받는 HTML에 이미 들어 있도록 site-page.js가 이 함수로 바꿔 끼운다.
// 파일 이름이 _로 시작해서 Vercel 함수로 따로 열리지 않는다.
const ORIGIN = "https://ghsnu.com";
const SITE_NAME = "서울대학교 Growth Hackers";
const DEFAULT_IMAGE = ORIGIN + "/site/assets/favicon.png";

export const escapeAttr = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * meta: 백엔드 GET /api/v1/site/meta의 data({ title, description, image, path }).
 * meta가 null이면(없는 id·숨긴 항목) 검색에 안 잡히게 noindex만 붙이고 나머지는 틀 그대로.
 */
export function injectMeta(html, meta, type = "website") {
  if (!meta) return html.replace("</head>", '<meta name="robots" content="noindex">\n</head>');
  const url = ORIGIN + meta.path;
  const image = meta.image || DEFAULT_IMAGE;
  const tags = [
    `<title>${escapeAttr(meta.title)}</title>`,
    `<meta name="description" content="${escapeAttr(meta.description)}">`,
    `<link rel="canonical" href="${escapeAttr(url)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:locale" content="ko_KR">`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}">`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}">`,
    `<meta property="og:url" content="${escapeAttr(url)}">`,
    `<meta property="og:image" content="${escapeAttr(image)}">`,
    `<meta name="twitter:card" content="summary">`,
  ].join("\n");
  return (
    html
      // 틀에 원래 있던 같은 태그는 빼고 새 값 하나만 남긴다.
      .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
      .replace(/<meta\s+name="description"[^>]*>\s*/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, "")
      .replace(/<meta\s+(property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\s*/gi, "")
      .replace("</head>", tags + "\n</head>")
  );
}
