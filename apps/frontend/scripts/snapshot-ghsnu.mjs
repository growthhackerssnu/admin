// ghsnu.com(크리에이터링크)을 그대로 복제한 정적 페이지를 만든다. 결과는 커밋 대상이다.
//   public/site/<페이지>.html  — 브라우저가 다 그린 뒤의 HTML(스크립트만 뺌). INTRO는 index.html.
//   public/site/project-view.html — 프로젝트 상세 틀(/PROJECT/view/…). 내용은 site.js가 채운다.
//   public/site/member-view.html  — 멤버 상세 틀(/MEMBERS/view/…). 내용은 site.js가 채운다.
//   public/site/assets/css/    — 원본이 쓰는 CSS 파일
// 동작(메뉴 열기, 프로젝트·멤버 목록 연동, /pr 편집)은 손으로 쓴 public/site/assets/site.js가 맡는다.
//
// 페이지가 자바스크립트로 그려지므로 로컬 Chrome의 headless --dump-dom으로 받는다(macOS 경로 기본).
// 사용: node apps/frontend/scripts/snapshot-ghsnu.mjs   (CHROME=/path/to/chrome 로 바꿀 수 있다)
// 그다음 반드시 npm run site:mirror-images -w apps/backend — 원본 이미지를 Supabase Storage로 옮기고 주소를 바꾼다.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ORIGIN = "https://ghsnu.com";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/site");
// 원본 메뉴에서 보이는 페이지(display on). INTRO가 첫 화면이다.
const PAGES = [
  "INTRO", "INTRODUCTION", "GREETINGS", "EDUCATION", "PROJECT", "INDUSTRIAL-COLLABORATION",
  "NETWORKING", "MEMBERS", "ALUMNI-MESSAGE", "PROCESS", "ANNOUNCEMENT", "FAQ",
];
// 우리 데이터로 바꿔 그릴 갤러리 블록(원본 data-id).
// 프로젝트 상세(project-view.html)의 제목·구분선·본문 블록은 틀로 쓰고, 그 뒤 블록(워프스페이스 내용)은 site.js가 지운다.
const LINKED = {
  18034908: "projects",
  20792011: "logos", // 첫 화면 기업 로고 띠(slick) — site.js가 공개 프로젝트 로고로 다시 그리고 흘린다
  1838113: "members",
  22334247: "project-nav",
  22334248: "project-title",
  22334249: "project-divider",
  22334250: "project-body",
  21344208: "member-nav",
  21344209: "member-body",
  4173296: "announcements", // JOIN US 공지 게시판 — 글은 /pr의 content.boards
  16922594: "faq", // JOIN US FAQ 게시판 — 글은 /pr의 content.boards
};
// 운영 기수의 회장단으로 일부만 바꿀 블록(원본 data-id). 글은 /pr에서 고칠 수 있어야 해서 data-linked와 따로 표시한다.
// greeting: 인사말(GREETINGS)의 회장 사진·이름 / contacts: 첫 화면(INTRO)의 "회장 … | 전화" 연락처.
const LEADERS = {
  16994843: "greeting",
  16999496: "contacts",
};
const PROJECT_VIEW = "/PROJECT/view/6308380";
const MEMBER_VIEW = "/MEMBERS/view/6019590";

const fileOf = (page) => (page === "INTRO" ? "index.html" : `${page}.html`);
const sitePath = (page) => `/site/${fileOf(page)}`;

function dumpDom(url) {
  return execFileSync(
    CHROME,
    ["--headless=new", "--disable-gpu", "--window-size=1440,4000", "--virtual-time-budget=12000", "--dump-dom", url],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] },
  );
}

const cssFiles = new Map(); // 원본 경로 → 저장한 파일 이름
function localCss(href) {
  const clean = href.split("?")[0];
  // 원본은 같은 파일에 요청마다 다른 버전 번호(common.1795654303.css)를 붙인다 — 번호를 떼고 한 벌만 둔다.
  const name = clean.replace(/^\//, "").replaceAll("/", "_").replace(/\.\d{6,}(?=\.css$)/, "");
  cssFiles.set(href, name);
  return `/site/assets/css/${name}`;
}

function rewriteLinks(html) {
  return html
    // 본문 글에 박힌 절대 주소(https://www.ghsnu.com/EDUCATION, "INDUSTRIAL COLLABORATION")도 복제 페이지로.
    .replace(/href="https?:\/\/(?:www\.)?ghsnu\.com\/([A-Z][A-Z -]*)"/g, (all, page) => {
      const name = page.replaceAll(" ", "-");
      return PAGES.includes(name) ? `href="${sitePath(name)}"` : all;
    })
    .replace(/href="\/(?:INTRO)?"/g, `href="${sitePath("INTRO")}"`)
    .replace(/href="\/([A-Za-z-]+)"/g, (all, page) => (PAGES.includes(page) ? `href="${sitePath(page)}"` : all))
    .replace(/(src|href)="\/(?!\/|site\/)([^"]*)"/g, (all, attr, rest) => `${attr}="${ORIGIN}/${rest}"`);
}

function build(dom, { title, canonical }) {
  const head = dom.slice(0, dom.indexOf("<body"));
  const bodyOpen = dom.match(/<body[^>]*>/)[0];
  let body = dom.slice(dom.indexOf(bodyOpen) + bodyOpen.length, dom.lastIndexOf("</body>"));
  body = body
    .replace(/<script\b[\s\S]*?<\/script>/g, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/g, "")
    // 원본은 스크립트가 준비되면 메뉴를 보이게 한다 — 스크립트가 없으니 숨기는 규칙을 뺀다.
    .replace(/\.dsgn-body header,[^{]*\{\s*opacity:\s*0;\s*\}/g, "");
  // 본문 중간에 붙은 CSS 링크(메뉴·갤러리 블록 CSS 등)도 로컬 사본으로.
  body = body.replace(/<link\b[^>]*stylesheet[^>]*>/g, (tag) => {
    const href = tag.match(/href="([^"]+)"/)?.[1];
    if (!href || href.includes("aos.")) return "";
    return href.startsWith("/") && !href.startsWith("//") ? `<link rel="stylesheet" href="${localCss(href)}">` : tag;
  });
  for (const [id, kind] of Object.entries(LINKED))
    body = body.replace(`data-id="${id}"`, `data-id="${id}" data-linked="${kind}"`);
  for (const [id, kind] of Object.entries(LEADERS))
    body = body.replace(`data-id="${id}"`, `data-id="${id}" data-ghs-leader="${kind}"`);
  // 상세 페이지 아래의 "다른 항목" 목록(원본 page_bottom 블록)
  body = body.replace(/data-id="page_bottom_\d+"/, (attr) => `${attr} data-linked="bottom-list"`);
  const links = [...head.matchAll(/<link\b[^>]*stylesheet[^>]*>/g)]
    .map(([tag]) => tag.match(/href="([^"]+)"/)[1])
    .filter((href) => !href.includes("aos.")) // 등장 애니메이션 CSS는 스크립트 없이는 내용을 숨긴다
    .map((href) => `<link rel="stylesheet" href="${href.startsWith("/") && !href.startsWith("//") ? localCss(href) : href}">`);
  const styles = [...head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/opacity:\s*0;\s*\}/.test(tag) || !tag.includes(".dsgn-body header"));
  return rewriteLinks(`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<!-- Google tag (gtag.js) — 측정은 ghsnu.com에서만(staging·admin 미리보기 제외) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-D2G014PB7W"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  if (location.hostname === 'ghsnu.com') gtag('config', 'G-D2G014PB7W');
</script>
<title>${title}</title>
${canonical ? `<link rel="canonical" href="https://ghsnu.com${canonical}">\n` : ""}<link rel="icon" href="//storage.googleapis.com/cr-resource/image/e1f306479d61f2f9e90a4b4525eb4ab4/growthhackers/growthhackers-favicon.ico">
${links.join("\n")}
${styles.join("\n")}
<link rel="stylesheet" href="/site/assets/site.css">
</head>
${bodyOpen.replace(/class="([^"]*)"/, 'class="$1 ghs-clone"')}
<script>document.documentElement.classList.add("ghs-pending")</script>
${body}
<script src="/site/assets/purify.min.js"></script>
<script src="/site/assets/site.js"></script>
</body>
</html>
`);
}

for (const dir of ["assets/css", "assets/fonts"]) {
  rmSync(path.join(OUT, dir), { recursive: true, force: true });
  mkdirSync(path.join(OUT, dir), { recursive: true });
}
for (const page of PAGES) {
  process.stdout.write(`${page} … `);
  const dom = dumpDom(page === "INTRO" ? `${ORIGIN}/` : `${ORIGIN}/${page}`);
  writeFileSync(path.join(OUT, fileOf(page)), build(dom, { title: "Growth Hackers in SNU", canonical: page === "INTRO" ? "/" : `/${page}` }));
  console.log("ok");
}
process.stdout.write("PROJECT view … ");
writeFileSync(path.join(OUT, "project-view.html"), build(dumpDom(ORIGIN + PROJECT_VIEW), { title: "PROJECT | Growth Hackers in SNU" }));
console.log("ok");
process.stdout.write("MEMBERS view … ");
writeFileSync(path.join(OUT, "member-view.html"), build(dumpDom(ORIGIN + MEMBER_VIEW), { title: "MEMBERS | Growth Hackers in SNU" }));
console.log("ok");

const saved = new Set();
// 페이지 안 <style>이 크리에이터링크 서버(cr-resource)에서 읽는 웹폰트(Pretendard 등)도 로컬로 받는다.
// 요즘 브라우저가 쓰는 woff2·woff만 받는다(ttf·eot·otf는 수십 MB라 원본 주소로 남겨 둔다 — 쓰이지 않음).
const FONT_URL = /(?:https?:)?\/\/storage\.googleapis\.com\/cr-resource\/fonts\/([^"')\s?#]+\.woff2?)(?=[?#"')\s])/g;
for (const file of readdirSync(OUT).filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(path.join(OUT, file), "utf8");
  for (const [url, name] of html.matchAll(FONT_URL)) {
    if (saved.has(`font:${name}`)) continue;
    saved.add(`font:${name}`);
    const res = await fetch(url.startsWith("//") ? `https:${url}` : url);
    if (res.ok) writeFileSync(path.join(OUT, "assets/fonts", name), Buffer.from(await res.arrayBuffer()));
  }
  writeFileSync(path.join(OUT, file), html.replace(FONT_URL, (_, name) => `/site/assets/fonts/${name}`));
}
for (const [href, name] of cssFiles) {
  if (saved.has(name)) continue;
  saved.add(name);
  const url = new URL(href, ORIGIN);
  let css = await (await fetch(url)).text();
  // CSS 안의 상대 경로: 폰트 파일은 로컬로 받고(다른 도메인 폰트는 브라우저가 막는다), 이미지는 원본 주소로.
  const fonts = [];
  css = css.replace(/url\(\s*(['"]?)(?!data:|https?:|\/\/)([^'")]+)\1\s*\)/g, (_, q, rel) => {
    const abs = new URL(rel, url);
    if (!/\.(woff2?|ttf|eot|otf)$/i.test(abs.pathname) && !/\.svg$/i.test(abs.pathname) || !abs.pathname.includes("font")) return `url(${q}${abs}${q})`;
    const file = path.basename(abs.pathname);
    fonts.push([abs, file]);
    return `url(${q}/site/assets/fonts/${file}${abs.search}${abs.hash}${q})`;
  });
  for (const [abs, file] of fonts) {
    if (saved.has(`font:${file}`)) continue;
    saved.add(`font:${file}`);
    const res = await fetch(new URL(abs.pathname, ORIGIN));
    if (res.ok) writeFileSync(path.join(OUT, "assets/fonts", file), Buffer.from(await res.arrayBuffer()));
  }
  writeFileSync(path.join(OUT, "assets/css", name), css);
}
console.log(`CSS·폰트 ${saved.size}개 저장`);
