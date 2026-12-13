import { readFile } from "node:fs/promises";
import { injectFaq, injectMeta } from "./_head.js";

// GET /member-view?id=…, /project-view?id=…, /ANNOUNCEMENT?id=… (vercel.json rewrite → /api/site-page?page=…&id=…)
// GET /FAQ (vercel.json rewrite → /api/site-page?page=FAQ): 정적 틀 그대로에 공개본 FAQ 질문·답을 FAQPage 구조화 데이터로 덧붙인다.
// 정적 틀(public/site/*.html)에 백엔드가 정한 제목·설명·OG를 넣어 돌려준다(_head.js).
// 나머지 화면은 지금처럼 site.js가 그린다. 백엔드가 안 되면 틀을 그대로 준다 — 화면은 JS가 채우니 방문자에겐 차이가 없다.
// 틀을 끝내 못 읽거나 무슨 일이 생기면 정적 페이지(/site/X.html?id=…)로 보낸다. 500은 내지 않는다.
const PAGES = { "member-view": "profile", "project-view": "article", ANNOUNCEMENT: "article", FAQ: "website" };
// 경로를 글자 그대로 적어야 Vercel이 함수 묶음에 틀 파일을 같이 넣는다(vercel.json includeFiles도 같은 파일).
const TEMPLATES = {
  "member-view": () => readFile(new URL("../public/site/member-view.html", import.meta.url), "utf8"),
  "project-view": () => readFile(new URL("../public/site/project-view.html", import.meta.url), "utf8"),
  ANNOUNCEMENT: () => readFile(new URL("../public/site/ANNOUNCEMENT.html", import.meta.url), "utf8"),
  FAQ: () => readFile(new URL("../public/site/FAQ.html", import.meta.url), "utf8"),
};
const API = (host) =>
  host === "staging.ghsnu.com"
    ? "https://staging---admin-backend-ebyvikzkma-du.a.run.app"
    : "https://admin-backend-ebyvikzkma-du.a.run.app";

async function fetchMeta(host, page, id) {
  const url = `${API(host)}/api/v1/site/meta?page=${encodeURIComponent(page)}${id ? "&id=" + encodeURIComponent(id) : ""}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const body = await res.json().catch(() => null);
    // "없는 항목"은 이 API가 NOT_FOUND로 답할 때만. 백엔드가 아직 이 API 없이 배포 중일 때의 404(Next 기본 HTML)는 오류로 본다
    // — 그때 noindex를 붙이면 운영 배포 몇 분 사이에 멀쩡한 페이지가 검색에서 빠질 수 있다.
    if (res.status === 404 && body?.error?.code === "NOT_FOUND") return { found: false };
    if (!res.ok || !body?.data) return null;
    return { found: true, meta: body.data };
  } catch {
    return null;
  }
}

async function template(page, origin) {
  try {
    return await TEMPLATES[page]();
  } catch (error) {
    console.error("[site-page] template file", page, error);
  }
  // 같은 배포의 정적 파일로 한 번 더.
  try {
    const res = await fetch(`${origin}/site/${page}.html`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) return await res.text();
  } catch (error) {
    console.error("[site-page] template fetch", page, error);
  }
  return null;
}

// Node 기본 형식(req, res) — 프레임워크 없는 Vercel 프로젝트에서 가장 확실하게 도는 모양.
export default async function handler(req, res) {
  const host = String(req.headers.host || "").split(":")[0];
  const origin = `https://${host || "ghsnu.com"}`;
  const url = new URL(req.url, origin);
  const page = url.searchParams.get("page");
  const id = url.searchParams.get("id");
  if (!Object.prototype.hasOwnProperty.call(PAGES, page)) {
    res.statusCode = 404;
    return res.end("Not found");
  }
  const staticHref = `/site/${page}.html${id ? "?id=" + encodeURIComponent(id) : ""}`;
  const fallback = () => {
    res.statusCode = 307;
    res.setHeader("Location", staticHref);
    res.setHeader("Cache-Control", "no-store");
    return res.end();
  };
  try {
    let html = await template(page, origin);
    if (html == null) return fallback();
    if (page === "FAQ") {
      // 백엔드가 안 되거나 FAQ가 비었으면 틀 그대로(화면은 site.js가 그린다).
      const result = await fetchMeta(host, page, null);
      if (result?.found) html = injectFaq(html, result.meta.faq);
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", result ? "public, s-maxage=300, stale-while-revalidate=86400" : "public, s-maxage=30");
      return res.end(html);
    }
    const result = id ? await fetchMeta(host, page, id) : null;
    // 공지는 게시판을 /pr로 옮기기 전이면 백엔드에 글이 없다 — 그땐 noindex 없이 틀 그대로.
    if (result && (result.found || page !== "ANNOUNCEMENT")) html = injectMeta(html, result.found ? result.meta : null, PAGES[page]);
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    // 백엔드가 안 됐을 때(result null)는 짧게만 둔다.
    res.setHeader("Cache-Control", result ? "public, s-maxage=300, stale-while-revalidate=86400" : "public, s-maxage=30");
    return res.end(html);
  } catch (error) {
    console.error("[site-page]", error);
    return fallback();
  }
}
