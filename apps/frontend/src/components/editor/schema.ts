import { Schema, type MarkSpec, type Node, type NodeSpec } from "prosemirror-model";

// 블록 편집기 문서 모양(ProseMirror 스키마). 저장 형식과는 상관없다 — 형식마다 어댑터가 이 문서와 오간다
// (Notion 백서: projects/lib/whitepaperDoc.ts, 공개 소개: site/introDoc.ts, 퀘스트 마크다운: quest/markdownDoc.ts).
//
// 문서는 평평한 블록 목록이고, 하위 블록은 depth(들여쓰기 단계)로 나타낸다: 어떤 블록 뒤에 depth가 하나 큰 블록들이
// 오면 그 블록의 자식이다(Notion처럼 Tab·Shift+Tab). 열(columns > column)만 안에 다시 블록 목록을 품는다.
// 블록마다 id(원본 저장소의 블록 id, 새 블록은 null)를 달아 어댑터가 바뀐 것만 쓰게 한다.
// kept는 이 편집기로 고칠 수 없는 원본 블록이다 — 어댑터가 그리는 대로 보여 주고 손대지 않는다.

export type BlockName =
  | "paragraph" | "heading" | "bullet" | "numbered" | "todo" | "toggle" | "quote" | "callout" | "code_block"
  | "divider" | "image" | "table" | "columns" | "kept";
export type MarkName = "bold" | "italic" | "underline" | "strike" | "code" | "link" | "color";

export type EditorFeatures = {
  blocks: BlockName[];
  marks: MarkName[];
  /** 하위 블록(들여쓰기)을 쓸 수 있는지 */
  nesting?: boolean;
  /** 블록 안 줄바꿈(Shift+Enter) */
  hardBreak?: boolean;
  /** 제목 단계 수(1~6). 기본 3 */
  headingLevels?: number;
  /** 제목1을 그릴 태그 번호(백서는 읽기 화면처럼 h2부터). 기본 1 */
  headingTag?: number;
  /** 이미지 설명(캡션)을 쓰는지 */
  imageCaption?: boolean;
  /** 이미지 크기 고르기(작게·보통·꽉 차게). 주소 끝 "#w=50"·"#w=75"로 적는다 — 공개 소개(홈페이지 site.js가 읽는다). */
  imageSizes?: boolean;
  /** 코드 블록을 머메이드 다이어그램으로만 쓴다(공개 소개). */
  diagram?: boolean;
  /** 하위 블록을 가질 수 있는 블록(기본: 글 블록 전부, 토글 제목). */
  parents?: BlockName[];
  /** 멘션·수식 같은 고칠 수 없는 글 조각 */
  mentions?: boolean;
};

const blockAttrs = { depth: { default: 0 }, id: { default: null }, color: { default: null } };
const depthStyle = (n: Node) => (n.attrs.depth ? { style: `--depth:${n.attrs.depth}` } : {});
const cls = (base: string, n: Node) => `${base}${n.attrs.depth ? " ed-nested" : ""}`;
const textBlock = (spec: NodeSpec): NodeSpec => ({ group: "block", content: "inline*", ...spec, attrs: { ...blockAttrs, ...spec.attrs } });

function nodeSpecs(f: EditorFeatures): Record<string, NodeSpec> {
  const tag = f.headingTag ?? 1;
  const levels = f.headingLevels ?? 3;
  const toggleBtn = (n: Node) => ["button", { class: "ed-toggle-btn", contenteditable: "false", tabindex: "-1", "aria-label": n.attrs.open ? "접기" : "펼치기" }];
  const all: Record<BlockName, NodeSpec> = {
    paragraph: textBlock({ parseDOM: [{ tag: "p" }], toDOM: (n) => ["p", { class: cls("", n), ...depthStyle(n) }, 0] }),
    heading: textBlock({
      attrs: { level: { default: 1 }, toggle: { default: false }, open: { default: true } },
      defining: true,
      parseDOM: [
        { tag: "[data-level]", getAttrs: (d) => ({ level: Number((d as HTMLElement).dataset.level) || 1, toggle: (d as HTMLElement).dataset.toggle === "true" }) },
        ...[1, 2, 3, 4, 5, 6].map((l) => ({ tag: `h${l}`, attrs: { level: Math.min(Math.max(l - tag + 1, 1), levels) } })),
      ],
      toDOM: (n) => {
        const attrs = { "data-level": n.attrs.level, class: cls(n.attrs.toggle ? "ed-toggle" : "", n), "data-open": String(n.attrs.open), ...depthStyle(n) };
        const h = `h${Math.min(n.attrs.level + tag - 1, 6)}`;
        return n.attrs.toggle ? [h, { ...attrs, "data-toggle": "true" }, toggleBtn(n), ["span", 0]] : [h, attrs, 0];
      },
    }),
    bullet: textBlock({ attrs: { spread: { default: false } }, parseDOM: [{ tag: "li.ed-bullet" }, { tag: "ul > li" }], toDOM: (n) => ["div", { class: cls("ed-li ed-bullet", n), ...depthStyle(n) }, 0] }),
    numbered: textBlock({
      attrs: { start: { default: null }, spread: { default: false } },
      parseDOM: [{ tag: "div.ed-numbered" }, { tag: "ol > li" }],
      toDOM: (n) => ["div", { class: cls("ed-li ed-numbered", n), ...depthStyle(n) }, 0],
    }),
    todo: textBlock({
      attrs: { checked: { default: false }, spread: { default: false } },
      parseDOM: [{ tag: "div.ed-todo", contentElement: ".ed-text", getAttrs: (d) => ({ checked: (d as HTMLElement).dataset.checked === "true" }) }],
      toDOM: (n) => [
        "div",
        { class: cls("notion-todo ed-todo", n), "data-checked": String(n.attrs.checked), ...depthStyle(n) },
        ["input", { type: "checkbox", class: "ed-check", contenteditable: "false", tabindex: "-1", ...(n.attrs.checked ? { checked: "" } : {}) }],
        ["div", { class: "ed-text" }, 0],
      ],
    }),
    toggle: textBlock({
      attrs: { open: { default: true } },
      parseDOM: [{ tag: "div.ed-toggle-block", contentElement: ".ed-text" }, { tag: "details", contentElement: "summary" }],
      toDOM: (n) => ["div", { class: cls("ed-toggle ed-toggle-block", n), "data-open": String(n.attrs.open), ...depthStyle(n) }, toggleBtn(n), ["div", { class: "ed-text" }, 0]],
    }),
    quote: textBlock({ parseDOM: [{ tag: "blockquote" }], toDOM: (n) => ["blockquote", { class: cls("", n), ...depthStyle(n) }, 0] }),
    callout: textBlock({
      attrs: { icon: { default: null } },
      parseDOM: [{ tag: "div.ed-callout", contentElement: ".ed-text" }],
      toDOM: (n) => {
        const icon = n.attrs.icon as { type?: string; emoji?: string } | null;
        return [
          "div",
          { class: cls("notion-callout ed-callout", n), ...depthStyle(n) },
          ...(icon?.type === "emoji" ? [["span", { class: "notion-callout-icon", contenteditable: "false" }, icon.emoji]] : []),
          ["div", { class: "ed-text" }, 0],
        ] as never;
      },
    }),
    code_block: {
      group: "block",
      content: "text*",
      marks: "",
      code: true,
      defining: true,
      attrs: { ...blockAttrs, language: { default: null }, caption: { default: null } },
      parseDOM: [{ tag: "pre", preserveWhitespace: "full", getAttrs: (d) => ({ language: (d as HTMLElement).dataset.language || null }) }],
      toDOM: (n) => ["pre", { class: cls("notion-code ed-code", n), "data-language": n.attrs.language ?? "", ...depthStyle(n) }, ["code", 0]],
    },
    divider: { group: "block", atom: true, attrs: blockAttrs, parseDOM: [{ tag: "hr" }], toDOM: (n) => ["hr", { class: cls("", n), ...depthStyle(n) }] },
    image: {
      group: "block",
      ...(f.imageCaption ? { content: "inline*" } : { atom: true }),
      draggable: false,
      attrs: { ...blockAttrs, url: {}, alt: { default: null }, title: { default: null }, hosted: { default: false } },
      parseDOM: [
        {
          tag: "img[src]",
          getAttrs: (d) => {
            const src = (d as HTMLElement).getAttribute("src") ?? "";
            return /^https?:\/\//.test(src) ? { url: src, alt: (d as HTMLElement).getAttribute("alt") } : false;
          },
        },
      ],
      toDOM: (n) => ["figure", { class: cls("notion-image ed-image", n), ...depthStyle(n) }, ["img", { src: n.attrs.url, alt: n.attrs.alt ?? "" }], ...(f.imageCaption ? [["figcaption", 0]] : [])] as never,
    },
    table: {
      group: "block",
      content: "table_row+",
      isolating: true,
      attrs: { ...blockAttrs, header: { default: false }, rowHeader: { default: false }, align: { default: null } },
      parseDOM: [{ tag: "table", getAttrs: (d) => ({ header: (d as HTMLElement).classList.contains("ed-has-header") || !!(d as HTMLElement).querySelector("th") }) }],
      toDOM: (n) => [
        "div",
        { class: cls("notion-table-wrap", n), ...depthStyle(n) },
        ["table", { class: `notion-table${n.attrs.header ? " ed-has-header" : ""}${n.attrs.rowHeader ? " ed-has-row-header" : ""}` }, ["tbody", 0]],
      ],
    },
    columns: {
      group: "block",
      content: "column+",
      isolating: true,
      attrs: blockAttrs,
      toDOM: (n) => ["div", { class: cls("notion-columns ed-columns", n), ...depthStyle(n) }, 0],
    },
    // 붙여 넣기로는 생기지 않게 parseDOM이 없다. 그리기는 편집기의 NodeView가 한다.
    kept: { group: "block", atom: true, selectable: false, draggable: false, attrs: { ...blockAttrs, label: {}, reason: { default: "" }, data: { default: null } }, toDOM: () => ["div", { class: "ed-kept" }] },
  };
  const specs: Record<string, NodeSpec> = { doc: { content: "block+" } };
  for (const name of new Set<BlockName>(["paragraph", ...f.blocks])) specs[name] = all[name];
  if (f.blocks.includes("table")) {
    specs.table_row = { content: "table_cell+", attrs: { id: { default: null } }, parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] };
    specs.table_cell = { content: "inline*", isolating: true, parseDOM: [{ tag: "td" }, { tag: "th" }], toDOM: () => ["td", 0] };
  }
  if (f.blocks.includes("columns"))
    specs.column = { content: "block+", isolating: true, attrs: { id: { default: null } }, toDOM: () => ["div", { class: "notion-column ed-column" }, 0] };
  specs.text = { group: "inline" };
  if (f.hardBreak !== false) specs.hard_break = { inline: true, group: "inline", selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] };
  if (f.mentions)
    specs.mention = {
      inline: true,
      group: "inline",
      atom: true,
      attrs: { label: {}, data: {} },
      parseDOM: [{ tag: "span.ed-mention[data-mention]", getAttrs: (d) => ({ label: d.textContent ?? "", data: JSON.parse((d as HTMLElement).dataset.mention!) }) }],
      toDOM: (n) => ["span", { class: "ed-mention", "data-mention": JSON.stringify(n.attrs.data) }, n.attrs.label],
    };
  return specs;
}

const SAFE_HREF = /^(https?:\/\/|mailto:|att:|\/)\S+$/;
export const isSafeHref = (href: string) => SAFE_HREF.test(href) && !/[\s]/.test(href);

const MARK_SPECS: Record<MarkName, MarkSpec> = {
  bold: { parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (d) => (d as HTMLElement).style.fontWeight !== "normal" && null }], toDOM: () => ["strong", 0] },
  italic: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
  underline: { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] },
  strike: { parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }], toDOM: () => ["s", 0] },
  code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
  link: {
    inclusive: false,
    attrs: { href: {}, title: { default: null } },
    parseDOM: [{ tag: "a[href]", getAttrs: (d) => (isSafeHref((d as HTMLElement).getAttribute("href") ?? "") ? { href: (d as HTMLElement).getAttribute("href") } : false) }],
    toDOM: (m) => ["a", { href: m.attrs.href, target: "_blank", rel: "noreferrer" }, 0],
  },
  // Notion 글자색·배경색 이름(red, blue_background …)
  color: {
    attrs: { color: {} },
    parseDOM: [{ tag: "span[data-color]", getAttrs: (d) => ({ color: (d as HTMLElement).dataset.color }) }],
    toDOM: (m) => ["span", { "data-color": m.attrs.color, class: `ed-color-${m.attrs.color}` }, 0],
  },
};

export function createSchema(f: EditorFeatures): Schema {
  const marks: Record<string, MarkSpec> = {};
  for (const m of ["link", "bold", "italic", "underline", "strike", "color", "code"] as MarkName[]) if (f.marks.includes(m)) marks[m] = MARK_SPECS[m];
  return new Schema({ nodes: nodeSpecs(f), marks });
}

/** 이 블록 아래에 하위 블록을 둘 수 있는지 */
export function canHaveChildren(node: Node, f: EditorFeatures): boolean {
  if (!f.nesting) return false;
  const name = node.type.name as BlockName;
  if (f.parents) return f.parents.includes(name) && (name !== "heading" || !!node.attrs.toggle);
  if (name === "heading") return !!node.attrs.toggle;
  return ["paragraph", "bullet", "numbered", "todo", "toggle", "quote", "callout"].includes(name);
}
