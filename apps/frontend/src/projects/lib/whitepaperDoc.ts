import { Schema, type Mark, type Node, type NodeSpec } from "prosemirror-model";
import type { RichTextSpan, WhitepaperBlock, WhitepaperEditUnit } from "../api";

// 백서 화면 편집기의 문서 모양(ProseMirror 스키마)과 서버 편집 단위(WhitepaperEditUnit) 사이 변환.
// 문서는 Notion 맨 위 블록 하나 = 맨 위 노드 하나로 평평하다(목록도 항목마다 노드). 그래서 노드 순서가 곧 블록 순서이고,
// 서버는 받은 단위를 줄 글로 바꿔 안 바뀐 블록은 그대로 둔다(apps/backend/src/hr/lib/whitepaperBody.ts).
// 글자 서식은 굵게·기울임·코드·링크 중 한 번에 하나만(서버 줄 글이 겹친 서식을 못 담는다) — 각 서식이 다른 서식을 밀어낸다.
// kept는 Notion에서만 고칠 수 있는 블록(이미지·토글·열 …)이다. 편집기에서 지우거나 옮길 수 없다.

const textBlock = (spec: NodeSpec): NodeSpec => ({ group: "block", content: "inline*", ...spec });

// 링크는 서버가 다시 읽을 수 있는 모양만(괄호·공백·| 없는 http(s) 주소).
export const SAFE_HREF = /^https?:\/\/[^\s()|]+$/;

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: textBlock({ parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] }),
    heading: textBlock({
      attrs: { level: { default: 1 } },
      defining: true,
      // 읽기 화면과 같이 제목1→h2, 제목2→h3, 제목3→h4로 그린다.
      parseDOM: [
        { tag: "h2[data-level], h3[data-level], h4[data-level]", getAttrs: (d) => ({ level: Number((d as HTMLElement).dataset.level) || 1 }) },
        { tag: "h1", attrs: { level: 1 } },
        { tag: "h2", attrs: { level: 2 } },
        { tag: "h3", attrs: { level: 3 } },
        { tag: "h4, h5, h6", attrs: { level: 3 } },
      ],
      toDOM: (n) => [`h${n.attrs.level + 1}`, { "data-level": n.attrs.level }, 0],
    }),
    bullet: textBlock({
      parseDOM: [{ tag: "div.wp-bullet" }, { tag: "ul li" }],
      toDOM: () => ["div", { class: "wp-li wp-bullet" }, 0],
    }),
    numbered: textBlock({
      parseDOM: [{ tag: "div.wp-numbered" }, { tag: "ol li" }],
      toDOM: () => ["div", { class: "wp-li wp-numbered" }, 0],
    }),
    todo: textBlock({
      attrs: { checked: { default: false } },
      parseDOM: [{ tag: "div.wp-todo", contentElement: "div", getAttrs: (d) => ({ checked: (d as HTMLElement).dataset.checked === "true" }) }],
      toDOM: (n) => [
        "div",
        { class: "notion-todo wp-todo", "data-checked": String(n.attrs.checked) },
        ["input", { type: "checkbox", class: "wp-check", contenteditable: "false", ...(n.attrs.checked ? { checked: "" } : {}) }],
        ["div", 0],
      ],
    }),
    quote: textBlock({ parseDOM: [{ tag: "blockquote" }], toDOM: () => ["blockquote", 0] }),
    callout: textBlock({
      attrs: { icon: { default: null } },
      parseDOM: [
        {
          tag: "div.wp-callout",
          contentElement: "div",
          getAttrs: (d) => ({ icon: (d as HTMLElement).querySelector(".notion-callout-icon")?.textContent || null }),
        },
      ],
      toDOM: (n) => [
        "div",
        { class: "notion-callout wp-callout" },
        ...(n.attrs.icon ? [["span", { class: "notion-callout-icon", contenteditable: "false" }, n.attrs.icon]] : []),
        ["div", 0],
      ] as never,
    }),
    divider: { group: "block", atom: true, parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] },
    table: {
      group: "block",
      content: "table_row+",
      isolating: true,
      attrs: { header: { default: false } },
      parseDOM: [
        {
          tag: "table",
          getAttrs: (d) => ({ header: (d as HTMLElement).classList.contains("wp-has-header") || !!(d as HTMLElement).querySelector("th") }),
        },
      ],
      toDOM: (n) => [
        "div",
        { class: "notion-table-wrap" },
        ["table", { class: `notion-table${n.attrs.header ? " wp-has-header" : ""}` }, ["tbody", 0]],
      ],
    },
    table_row: { content: "table_cell+", parseDOM: [{ tag: "tr" }], toDOM: () => ["tr", 0] },
    table_cell: { content: "inline*", isolating: true, parseDOM: [{ tag: "td" }, { tag: "th" }], toDOM: () => ["td", 0] },
    // 붙여 넣기로는 생기지 않게 parseDOM이 없다. 그리기는 편집기의 NodeView가 한다.
    kept: {
      group: "block",
      atom: true,
      selectable: false,
      draggable: false,
      attrs: { label: {}, blocks: { default: [] } },
      toDOM: (n) => ["div", { class: "wp-kept", "data-label": n.attrs.label }],
    },
    text: { group: "inline" },
    hard_break: { inline: true, group: "inline", selectable: false, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
  },
  marks: {
    bold: {
      excludes: "_",
      parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (d) => (d as HTMLElement).style.fontWeight !== "normal" && null }],
      toDOM: () => ["strong", 0],
    },
    italic: { excludes: "_", parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    code: { excludes: "_", parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
    link: {
      excludes: "_",
      inclusive: false,
      attrs: { href: {} },
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (d) => {
            const href = (d as HTMLElement).getAttribute("href") ?? "";
            return SAFE_HREF.test(href) ? { href } : false;
          },
        },
      ],
      toDOM: (m) => ["a", { href: m.attrs.href, target: "_blank", rel: "noreferrer" }, 0],
    },
  },
});

const N = schema.nodes;
const M = schema.marks;

// --- 서버 단위 → 문서 ---

function inline(spans: RichTextSpan[] = []): Node[] {
  const out: Node[] = [];
  for (const span of spans) {
    let marks: readonly Mark[] = [];
    // 서식이 둘 이상인 조각은 보존 블록이라 여기 오지 않지만, 오더라도 하나만 남는다(excludes).
    if (span.bold) marks = M.bold!.create().addToSet(marks);
    if (span.italic) marks = M.italic!.create().addToSet(marks);
    if (span.code) marks = M.code!.create().addToSet(marks);
    if (span.href) marks = M.link!.create({ href: span.href }).addToSet(marks);
    span.text.split("\n").forEach((piece, i) => {
      if (i > 0) out.push(N.hard_break!.create(null, null, marks));
      if (piece) out.push(schema.text(piece, marks));
    });
  }
  return out;
}

const TYPE_TO_NODE: Record<string, (b: WhitepaperBlock) => Node> = {
  paragraph: (b) => N.paragraph!.create(null, inline(b.richText)),
  heading_1: (b) => N.heading!.create({ level: 1 }, inline(b.richText)),
  heading_2: (b) => N.heading!.create({ level: 2 }, inline(b.richText)),
  heading_3: (b) => N.heading!.create({ level: 3 }, inline(b.richText)),
  bulleted_list_item: (b) => N.bullet!.create(null, inline(b.richText)),
  numbered_list_item: (b) => N.numbered!.create(null, inline(b.richText)),
  to_do: (b) => N.todo!.create({ checked: Boolean(b.checked) }, inline(b.richText)),
  quote: (b) => N.quote!.create(null, inline(b.richText)),
  callout: (b) => N.callout!.create({ icon: b.icon ?? null }, inline(b.richText)),
  divider: () => N.divider!.create(),
  table: (b) =>
    N.table!.create(
      { header: Boolean(b.hasColumnHeader) },
      (b.rows ?? []).map((cells) => N.table_row!.create(null, cells.map((cell) => N.table_cell!.create(null, inline(cell))))),
    ),
};

export function toDoc(units: WhitepaperEditUnit[]): Node {
  const nodes = units.map((u) => {
    if ("kept" in u) return N.kept!.create({ label: u.kept, blocks: u.blocks ?? [] });
    const make = TYPE_TO_NODE[u.type];
    // 서버는 고칠 수 있는 종류만 보낸다. 모르는 종류가 오면 열지 않는다(지워지면 안 되므로).
    if (!make) throw new Error(`편집할 수 없는 블록 종류: ${u.type}`);
    return make(u);
  });
  return N.doc!.create(null, nodes.length ? nodes : [N.paragraph!.create()]);
}

// --- 문서 → 서버 단위 ---

// 코드 서식은 ` 줄바꿈 |가 없는 글에만 붙일 수 있다(서버 줄 글 규칙). 그런 글은 서식 없이 보낸다.
const CODE_UNSAFE = /[`\n|]/;

function spans(node: Node): RichTextSpan[] {
  const out: RichTextSpan[] = [];
  node.forEach((child) => {
    const text = child.isText ? child.text! : child.type === N.hard_break ? "\n" : "";
    if (!text) return;
    const span: RichTextSpan = { text, href: null };
    for (const mark of child.marks) {
      if (mark.type === M.bold) span.bold = true;
      if (mark.type === M.italic) span.italic = true;
      if (mark.type === M.code) span.code = true;
      if (mark.type === M.link) span.href = mark.attrs.href as string;
    }
    const last = out[out.length - 1];
    if (last && last.href === span.href && last.bold === span.bold && last.italic === span.italic && last.code === span.code)
      last.text += text;
    else out.push(span);
  });
  for (const s of out) if (s.code && CODE_UNSAFE.test(s.text)) delete s.code;
  return out;
}

export function fromDoc(doc: Node): WhitepaperEditUnit[] {
  const units: WhitepaperEditUnit[] = [];
  doc.forEach((node) => {
    const t = node.type;
    if (t === N.kept) units.push({ kept: node.attrs.label as string });
    else if (t === N.divider) units.push({ type: "divider" });
    else if (t === N.table)
      units.push({
        type: "table",
        hasColumnHeader: Boolean(node.attrs.header),
        rows: Array.from({ length: node.childCount }, (_, r) => {
          const row = node.child(r);
          return Array.from({ length: row.childCount }, (_, c) => spans(row.child(c)));
        }),
      });
    else {
      const type =
        t === N.heading
          ? `heading_${node.attrs.level}`
          : t === N.bullet
            ? "bulleted_list_item"
            : t === N.numbered
              ? "numbered_list_item"
              : t === N.todo
                ? "to_do"
                : t.name;
      const unit: WhitepaperBlock = { type, richText: spans(node) };
      if (t === N.todo) unit.checked = Boolean(node.attrs.checked);
      if (t === N.callout) unit.icon = (node.attrs.icon as string | null) ?? null;
      units.push(unit);
    }
  });
  return units;
}

// 맨 위 보존 블록 자리표들(순서 그대로). 편집 중 이 값이 바뀌는 변경은 받지 않는다.
export function keptLabels(doc: Node): string {
  const labels: string[] = [];
  doc.forEach((n) => {
    if (n.type === N.kept) labels.push(n.attrs.label as string);
  });
  return labels.join("\n");
}
