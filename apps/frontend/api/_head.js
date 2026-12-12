// ghsnu.com 상세 페이지(멤버·프로젝트·공지 글)의 <head>에 검색용 제목·설명·대표 주소·OG를 넣는다.
// 상세 페이지는 HTML 틀 하나를 ?id로 나눠 쓰므로, 예전엔 site.js가 화면을 그린 뒤에야 제목이 바뀌었다.
// 검색엔진·링크 미리보기(카카오톡 등)가 처음 받는 HTML에 이미 들어 있도록 site-page.js가 이 함수로 바꿔 끼운다.
// 파일 이름이 _로 시작해서 Vercel 함수로 따로 열리지 않는다.
const ORIGIN = "https://ghsnu.com";
const SITE_NAME = "서울대학교 Growth Hackers";
const DEFAULT_IMAGE = ORIGIN + "/site/assets/favicon.png";

export const escapeAttr = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// 검색 제목 "A | 서울대학교 Growth Hackers …"의 " | " 앞부분(멤버 이름, "회사 프로젝트 · 한 줄 소개", 공지 제목).
export const pageHeading = (title) => {
  const cut = String(title).lastIndexOf(" | ");
  return cut > 0 ? String(title).slice(0, cut) : String(title);
};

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
  if (type === "profile") html = injectPerson(html, meta, url, image);
  return (
    html
      // 대표 제목(h1, 화면엔 숨김)도 이 항목 것으로. site.js setPageMeta와 같은 규칙.
      .replace(/(<h1 class="ghs-h1">)[\s\S]*?(<\/h1>)/, (_, open, close) => open + escapeAttr(pageHeading(meta.title)) + close)
      // 틀에 원래 있던 같은 태그는 빼고 새 값 하나만 남긴다.
      .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
      .replace(/<meta\s+name="description"[^>]*>\s*/gi, "")
      .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, "")
      .replace(/<meta\s+(property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\s*/gi, "")
      .replace("</head>", tags + "\n</head>")
  );
}

// 멤버 상세 틀(member-view.html)의 큰 사진 자리엔 원본 사이트 시절 사진(alt="김주형.JPG")이 박혀 있고, site.js가 나중에 바꾼다.
// 검색엔진이 그 사진이나 아래 "다른 멤버" 사진을 이 사람 사진으로 고르지 않도록 처음 HTML부터 본인 사진·이름으로 바꾸고,
// Person 구조화 데이터로 이름·사진을 알려 준다.
export function injectPerson(html, meta, url, image) {
  const name = meta.title.split(" | ")[0];
  // 정사각형 원본을 넣는다(세로 사진은 없는 사람도 있어서, 바꾸는 건 site.js가 실패 처리와 함께 한다).
  if (meta.image)
    // 큰 사진은 data-linked="member-body" 블록의 첫 <img>(원본 alt "김주형.JPG"는 한글 정규화가 달라 글자로 찾지 않는다).
    html = html.replace(
      /(data-linked="member-body"[\s\S]*?<img )src="[^"]*" alt="[^"]*"/,
      (_, head) => `${head}src="${escapeAttr(meta.image)}" alt="${escapeAttr(name)}"`,
    );
  const person = {
    "@context": "https://schema.org",
    "@type": "Person",
    name,
    description: meta.description,
    url,
    image,
    memberOf: { "@type": "Organization", "@id": ORIGIN + "/#organization", name: "Growth Hackers", url: ORIGIN + "/" },
  };
  // JSON 안의 "</script>"가 태그를 닫지 않도록 <를 이스케이프한다.
  const json = JSON.stringify(person).replace(/</g, "\\u003c");
  return html.replace("</head>", `<script type="application/ld+json">${json}</script>\n</head>`);
}
