// /pr에서 저장하는 홈페이지 블록 HTML을 서버에서 한 번 더 거른다(공개 화면은 site.js가 DOMPurify로 다시 거른다).
// 서버엔 DOM이 없어서 태그를 직접 읽는다: 허용한 태그·속성만 다시 써서 내보내고, 나머지 "<"는 글자(&lt;)로 바꾼다.
// 그래서 이상하게 생긴 태그(<img/src=x onerror=…> 등)는 태그로 살아남지 못한다.

// 원본 블록(scripts/snapshot-ghsnu.mjs가 떠 온 .element)에 실제로 있는 태그 + 흔한 서식 태그.
const TAGS = new Set(
  (
    "a abbr b blockquote br button caption center code col colgroup dd del div dl dt em figcaption figure font " +
    "h1 h2 h3 h4 h5 h6 hr i img input label li nav ol option p pre s select small span strike strong sub sup " +
    "table tbody td tfoot th thead tr u ul iframe svg path rect circle ellipse line polyline polygon g " +
    // INTRODUCTION 세 원 도식(그라데이션·겹친 부분 자르기·글자). 이름은 소문자로 남지만 브라우저가 SVG 안에서 linearGradient·clipPath로 되돌린다.
    "defs lineargradient stop clippath text"
  ).split(" "),
);
// 내용째 지우는 태그(안이 HTML로 읽히지 않는 태그 포함 — 안에 숨긴 태그가 빠져나오지 않게).
const DROP_WITH_CONTENT = "script|style|template|textarea|title|xmp|noembed|noframes|noscript|plaintext|object|math";
const ATTRS = new Set(
  (
    "class style id title alt href src width height target rel role tabindex type name value placeholder " +
    "colspan rowspan align valign border cellpadding cellspacing color face size disabled selected checked " +
    "frameborder allow allowfullscreen webkitallowfullscreen mozallowfullscreen loading autoplay loop muted preload poster draggable xml:space " +
    "viewbox d x y x1 y1 x2 y2 cx cy r rx ry points fill stroke stroke-width fill-rule clip-rule transform xmlns opacity " +
    "offset stop-color clip-path text-anchor font-size font-weight stroke-opacity stroke-linecap stroke-linejoin"
  ).split(" "),
);
const URL_ATTRS = new Set(["href", "src", "poster"]);
export const ALLOWED_IFRAME = /^(https?:)?\/\/(player\.vimeo\.com|www\.youtube\.com|www\.youtube-nocookie\.com)\//;

const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const TAG = new RegExp(`<(\\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\\s+${ATTR.source})*)\\s*\\/?>`, "g");

// 브라우저가 속성 값을 읽는 것처럼 문자 참조를 풀고 공백·제어 문자를 뺀 뒤 scheme을 본다.
function decoded(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_, d: string) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
    .replace(/&colon;/gi, ":")
    .replace(/&(tab|newline);/gi, "")
    .replace(/[\u0000- \u007f-\u009f]/g, "")
    .toLowerCase();
}

function safeUrl(tag: string, value: string) {
  const url = decoded(value);
  if (tag === "iframe") return ALLOWED_IFRAME.test(url);
  const scheme = /^([a-z][a-z0-9+.-]*):/.exec(url)?.[1];
  // 상대 주소. 경로 앞에 ":"가 남아 있으면(풀지 못한 참조로 scheme을 숨긴 것 등) 버린다.
  if (!scheme) return !/^[^/?#]*:/.test(url);
  if (["http", "https", "mailto", "tel"].includes(scheme)) return true;
  return tag === "img" && /^data:image\/(png|gif|jpe?g|webp);/.test(url);
}

function rebuildTag(close: string, rawName: string, rawAttrs: string, selfClose = false) {
  const tag = rawName.toLowerCase();
  if (!TAGS.has(tag)) return "";
  if (close) return `</${tag}>`;
  const attrs: string[] = [];
  for (const m of rawAttrs.matchAll(ATTR)) {
    const name = m[1]!.toLowerCase();
    const value = m[2] ?? m[3] ?? m[4];
    if (!ATTRS.has(name) && !/^(data|aria)-[a-z0-9_.-]+$/.test(name)) continue;
    if (URL_ATTRS.has(name) && (value === undefined || !safeUrl(tag, value))) continue;
    attrs.push(value === undefined ? name : `${name}="${value.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"`);
  }
  if (tag === "iframe" && !attrs.some((a) => a.startsWith("src="))) return "";
  // svg 안의 <path/>는 "/>"가 있어야 다음 태그가 그 안으로 들어가지 않는다.
  return `<${tag}${attrs.map((a) => ` ${a}`).join("")}${selfClose ? " />" : ">"}`;
}

export function sanitizeBlockHtml(html: string): string {
  const escape = (text: string) => text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const prepared = html
    .replace(/<!--[\s\S]*?(-->|$)/g, "")
    // iframe은 안 내용 없이 여는 태그만 다시 쓴다(허용한 주소가 아니면 통째로 빠진다).
    .replace(/<iframe\b[^>]*>[\s\S]*?(<\/iframe\s*>|$)/gi, (whole) => {
      const open = new RegExp(TAG.source).exec(whole);
      const rebuilt = open?.index === 0 ? rebuildTag("", "iframe", open[3] ?? "") : "";
      return rebuilt && `${rebuilt}</iframe>`;
    })
    .replace(new RegExp(`<(${DROP_WITH_CONTENT})\\b[\\s\\S]*?(<\\/\\1\\s*>|$)`, "gi"), "")
    .replace(new RegExp(`<\\/(${DROP_WITH_CONTENT})\\b[^>]*>?`, "gi"), "");
  let out = "";
  let last = 0;
  for (const m of prepared.matchAll(TAG)) {
    out += escape(prepared.slice(last, m.index)) + rebuildTag(m[1]!, m[2]!, m[3] ?? "", m[0].endsWith("/>"));
    last = m.index! + m[0].length;
  }
  return out + escape(prepared.slice(last));
}

/** content.pages[페이지][블록] HTML만 거른다. 나머지(숨길 항목·운영 기수)는 HTML로 그리지 않는다. */
export function sanitizeSiteContent<T extends Record<string, unknown>>(content: T): T {
  const pages = content.pages;
  if (!pages || typeof pages !== "object") return content;
  const clean: Record<string, Record<string, string>> = {};
  for (const [page, blocks] of Object.entries(pages as Record<string, unknown>)) {
    if (!blocks || typeof blocks !== "object") continue;
    clean[page] = {};
    for (const [id, html] of Object.entries(blocks as Record<string, unknown>))
      if (typeof html === "string") clean[page][id] = sanitizeBlockHtml(html);
  }
  return { ...content, pages: clean };
}
