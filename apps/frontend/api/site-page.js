import { readFile } from "node:fs/promises";
import path from "node:path";
import { injectMeta } from "./_head.js";

// GET /member-view?id=…, /project-view?id=…, /ANNOUNCEMENT?id=… (vercel.json rewrite → /api/site-page?page=…&id=…)
// 정적 틀(public/site/*.html)에 백엔드가 정한 제목·설명·OG를 넣어 돌려준다(_head.js).
// 나머지 화면은 지금처럼 site.js가 그린다. 백엔드가 안 되면 틀을 그대로 준다 — 화면은 JS가 채우니 방문자에겐 차이가 없다.
const PAGES = { "member-view": "profile", "project-view": "article", ANNOUNCEMENT: "article" };
const API = (host) =>
  host === "staging.ghsnu.com"
    ? "https://staging---admin-backend-ebyvikzkma-du.a.run.app"
    : "https://admin-backend-ebyvikzkma-du.a.run.app";

async function fetchMeta(host, page, id) {
  const url = `${API(host)}/api/v1/site/meta?page=${encodeURIComponent(page)}&id=${encodeURIComponent(id)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (res.status === 404) return { found: false };
    if (!res.ok) return null;
    return { found: true, meta: (await res.json()).data };
  } catch {
    return null;
  }
}

export async function GET(request) {
  const url = new URL(request.url);
  const page = url.searchParams.get("page");
  const id = url.searchParams.get("id");
  if (!Object.hasOwn(PAGES, page)) return new Response("Not found", { status: 404 });
  let html = await readFile(path.join(process.cwd(), "public/site", page + ".html"), "utf8");
  const host = (request.headers.get("host") || "").split(":")[0];
  const result = id ? await fetchMeta(host, page, id) : null;
  // 공지는 게시판을 /pr로 옮기기 전이면 백엔드에 글이 없다 — 그땐 noindex 없이 틀 그대로.
  if (result && (result.found || page !== "ANNOUNCEMENT")) html = injectMeta(html, result.found ? result.meta : null, PAGES[page]);
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // 백엔드가 안 됐을 때(result null)는 짧게만 둔다.
      "Cache-Control": result ? "public, s-maxage=300, stale-while-revalidate=86400" : "public, s-maxage=30",
    },
  });
}
