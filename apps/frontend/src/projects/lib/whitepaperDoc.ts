import type { Mark, Node } from "prosemirror-model";
import { createSchema, type EditorFeatures } from "../../components/editor/schema";
import type { WhitepaperBlock } from "../api";

// 백서(Notion 블록 트리) ↔ 블록 편집기 문서 어댑터. 서버 모양은 apps/backend/src/hr/lib/whitepaperBody.ts의 EditUnit.
// 블록 트리를 편집기의 평평한 목록(하위 블록은 depth)으로 펴고, 저장할 때 다시 트리로 접는다. 블록마다 Notion id를
// 그대로 들고 다녀서 서버가 바뀐 블록만 고친다. 안 고친 블록은 서버가 읽은 것과 똑같이 돌아가야 한다(왕복 테스트).

export type Span = {
  text: string;
  href?: string | null;
  bold?: true;
  italic?: true;
  strikethrough?: true;
  underline?: true;
  code?: true;
  color?: string;
  mention?: Record<string, unknown>;
  equation?: string;
};
export type Icon = { type: string; [key: string]: unknown } | null;
export type EditBlock = {
  id?: string | null;
  type: string;
  richText?: Span[];
  color?: string;
  checked?: boolean;
  icon?: Icon;
  toggleable?: boolean;
  language?: string;
  caption?: Span[];
  url?: string;
  hosted?: boolean;
  hasColumnHeader?: boolean;
  hasRowHeader?: boolean;
  cells?: Span[][];
  children?: EditUnit[];
};
export type KeptUnit = { kept: string; id: string; reason: string; blocks?: WhitepaperBlock[] };
export type EditUnit = EditBlock | KeptUnit;
export const isKept = (u: EditUnit): u is KeptUnit => "kept" in u;

export const features: EditorFeatures = {
  blocks: ["paragraph", "heading", "bullet", "numbered", "todo", "toggle", "quote", "callout", "code_block", "divider", "image", "table", "columns", "kept"],
  marks: ["bold", "italic", "underline", "strike", "code", "link", "color"],
  nesting: true,
  hardBreak: true,
  headingLevels: 3,
  headingTag: 2, // 읽기 화면처럼 제목1 → h2
  imageCaption: true,
  mentions: true,
};
export const schema = createSchema(features);
const N = schema.nodes;
const M = schema.marks;

// --- 서버 → 문서 ---

function inline(spans: Span[] = []): Node[] {
  const out: Node[] = [];
  for (const s of spans) {
    let marks: readonly Mark[] = [];
    const add = (m: Mark) => (marks = m.addToSet(marks));
    if (s.bold) add(M.bold!.create());
    if (s.italic) add(M.italic!.create());
    if (s.underline) add(M.underline!.create());
    if (s.strikethrough) add(M.strike!.create());
    if (s.code) add(M.code!.create());
    if (s.color) add(M.color!.create({ color: s.color }));
    if (s.href) add(M.link!.create({ href: s.href }));
    if (s.mention || s.equation !== undefined) {
      out.push(N.mention!.create({ label: s.text, data: s.mention ? { mention: s.mention } : { equation: s.equation } }, null, marks));
      continue;
    }
    s.text.split("\n").forEach((piece, i) => {
      if (i > 0) out.push(N.hard_break!.create(null, null, marks));
      if (piece) out.push(schema.text(piece, marks));
    });
  }
  return out;
}

const TEXT_NODE: Record<string, string> = {
  paragraph: "paragraph",
  bulleted_list_item: "bullet",
  numbered_list_item: "numbered",
  to_do: "todo",
  toggle: "toggle",
  quote: "quote",
  callout: "callout",
};

function flatten(units: EditUnit[], depth: number): Node[] {
  return units.flatMap((u) => {
    const base = { id: u.id ?? null, depth };
    if (isKept(u)) return [N.kept!.create({ ...base, label: u.kept, reason: u.reason, data: u.blocks ?? [] })];
    const attrs = { ...base, color: u.color ?? null };
    let node: Node;
    if (u.type.startsWith("heading_"))
      node = N.heading!.create({ ...attrs, level: Number(u.type.slice(-1)), toggle: !!u.toggleable, open: !u.toggleable }, inline(u.richText));
    else if (TEXT_NODE[u.type]) {
      const extra = u.type === "to_do" ? { checked: !!u.checked } : u.type === "callout" ? { icon: u.icon ?? null } : u.type === "toggle" ? { open: false } : {};
      node = N[TEXT_NODE[u.type]!]!.create({ ...attrs, ...extra }, inline(u.richText));
    } else if (u.type === "code") {
      const text = (u.richText ?? []).map((s) => s.text).join("");
      node = N.code_block!.create({ ...attrs, language: u.language ?? null, caption: u.caption ?? [] }, text ? schema.text(text) : null);
    } else if (u.type === "divider") node = N.divider!.create(attrs);
    else if (u.type === "image") node = N.image!.create({ ...attrs, url: u.url, hosted: !!u.hosted }, inline(u.caption));
    else if (u.type === "table")
      node = N.table!.create(
        { ...attrs, header: !!u.hasColumnHeader, rowHeader: !!u.hasRowHeader },
        (u.children ?? []).map((r) => N.table_row!.create({ id: r.id ?? null }, ((r as EditBlock).cells ?? []).map((c) => N.table_cell!.create(null, inline(c))))),
      );
    else if (u.type === "column_list")
      node = N.columns!.create(
        attrs,
        (u.children ?? []).map((c) => {
          const inner = flatten((c as EditBlock).children ?? [], 0);
          return N.column!.create({ id: c.id ?? null }, inner.length ? inner : [N.paragraph!.create()]);
        }),
      );
    else throw new Error(`편집할 수 없는 블록 종류: ${u.type}`);
    // 표 행·열은 위에서 안에 넣었다. 나머지 하위 블록은 depth를 하나 늘려 바로 뒤에 편다.
    const children = u.type === "table" || u.type === "column_list" ? [] : flatten(u.children ?? [], depth + 1);
    return [node, ...children];
  });
}

export function toDoc(units: EditUnit[]): Node {
  const nodes = flatten(units, 0);
  return N.doc!.create(null, nodes.length ? nodes : [N.paragraph!.create()]);
}

// --- 문서 → 서버 ---

const sameStyle = (a: Span, b: Span) =>
  !a.mention && !b.mention && a.equation === undefined && b.equation === undefined &&
  (a.href ?? null) === (b.href ?? null) && a.bold === b.bold && a.italic === b.italic && a.underline === b.underline &&
  a.strikethrough === b.strikethrough && a.code === b.code && a.color === b.color;

export function spansOf(node: Node): Span[] {
  const out: Span[] = [];
  node.forEach((child) => {
    const span: Span = { text: child.isText ? child.text! : child.type === N.hard_break ? "\n" : (child.attrs.label as string) ?? "" };
    for (const m of child.marks) {
      if (m.type === M.bold) span.bold = true;
      if (m.type === M.italic) span.italic = true;
      if (m.type === M.underline) span.underline = true;
      if (m.type === M.strike) span.strikethrough = true;
      if (m.type === M.code) span.code = true;
      if (m.type === M.color) span.color = m.attrs.color as string;
      if (m.type === M.link) span.href = m.attrs.href as string;
    }
    if (child.type === N.mention) {
      const data = child.attrs.data as { mention?: Record<string, unknown>; equation?: string };
      if (data.mention) span.mention = data.mention;
      else span.equation = data.equation ?? "";
      out.push(span);
      return;
    }
    if (!span.text) return;
    const last = out[out.length - 1];
    if (last && sameStyle(last, span)) last.text += span.text;
    else out.push(span);
  });
  return out;
}

const NODE_TYPE: Record<string, string> = { paragraph: "paragraph", bullet: "bulleted_list_item", numbered: "numbered_list_item", todo: "to_do", toggle: "toggle", quote: "quote", callout: "callout" };

function unitOf(node: Node): EditUnit {
  const a = node.attrs;
  const id = a.id ? { id: a.id as string } : {};
  if (node.type === N.kept) return { kept: a.label as string, id: a.id as string, reason: a.reason as string };
  const color = a.color ? { color: a.color as string } : {};
  const name = node.type.name;
  if (name === "heading")
    return { ...id, type: `heading_${a.level}`, richText: spansOf(node), ...color, ...(a.toggle ? { toggleable: true } : {}) };
  if (NODE_TYPE[name]) {
    const u: EditBlock = { ...id, type: NODE_TYPE[name]!, richText: spansOf(node), ...color };
    if (name === "todo") u.checked = !!a.checked;
    if (name === "callout") u.icon = (a.icon as Icon) ?? null;
    return u;
  }
  if (name === "code_block")
    return { ...id, type: "code", richText: node.textContent ? [{ text: node.textContent }] : [], ...color, language: (a.language as string) ?? "plain text", caption: (a.caption as Span[]) ?? [] };
  if (name === "divider") return { ...id, type: "divider", ...color };
  if (name === "image") return { ...id, type: "image", ...color, url: a.url as string, ...(a.hosted ? { hosted: true } : {}), caption: spansOf(node) };
  if (name === "table") {
    const children: EditUnit[] = [];
    node.forEach((row) => {
      const cells: Span[][] = [];
      row.forEach((cell) => cells.push(spansOf(cell)));
      children.push({ ...(row.attrs.id ? { id: row.attrs.id as string } : {}), type: "table_row", cells });
    });
    return { ...id, type: "table", ...color, hasColumnHeader: !!a.header, hasRowHeader: !!a.rowHeader, children };
  }
  if (name === "columns") {
    const children: EditUnit[] = [];
    node.forEach((col) => {
      const inner = fold(col);
      children.push({ ...(col.attrs.id ? { id: col.attrs.id as string } : {}), type: "column", ...(inner.length ? { children: inner } : {}) });
    });
    return { ...id, type: "column_list", ...color, children };
  }
  throw new Error(`알 수 없는 블록: ${name}`);
}

// 평평한 목록(depth) → 트리
function fold(container: Node): EditUnit[] {
  const root: EditUnit[] = [];
  const stack: { depth: number; unit: EditUnit }[] = [];
  container.forEach((node) => {
    const unit = unitOf(node);
    const depth = (node.attrs.depth as number) ?? 0;
    while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
    const parent = stack[stack.length - 1]?.unit;
    if (parent && !isKept(parent)) (parent.children ??= []).push(unit);
    else root.push(unit);
    stack.push({ depth, unit });
  });
  return root;
}

export const fromDoc = (doc: Node): EditUnit[] => fold(doc);

// --- 잠긴 블록 지키기 ---

// 다시 만들 수 없는 블록(서버 whitepaperBody.ts의 pinned와 같은 기준 — 그런 블록을 품은 블록도)
const pinnedSelf = (u: EditUnit): boolean =>
  isKept(u) ||
  (u.type === "image" && !!u.hosted) ||
  (u.type === "callout" && !!u.icon && u.icon.type !== "emoji" && u.icon.type !== "external") ||
  u.type === "column_list" ||
  u.type === "column" ||
  (!isKept(u) && (u.children ?? []).some(pinnedSelf));

type Pin = { id: string; parent: string; first: boolean; kept: boolean };
export function pins(units: EditUnit[], parent = "page"): Pin[] {
  return units.flatMap((u, i) => [
    ...(pinnedSelf(u) && u.id ? [{ id: u.id, parent, first: i === 0, kept: isKept(u) }] : []),
    ...(!isKept(u) && u.children ? pins(u.children, u.id ?? `new-${parent}-${i}`) : []),
  ]);
}

/** 보존 블록을 지우거나, 잠긴 블록의 자리(부모·서로의 순서)를 바꾸거나, 맨 앞 잠긴 블록 앞에 쓰는 변경을 막는다. */
export function makeGuard(initial: EditUnit[]) {
  const before = pins(initial);
  return (doc: Node): string | null => {
    const now = pins(fromDoc(doc));
    const ids = new Set(now.map((p) => p.id));
    if (before.some((p) => p.kept && !ids.has(p.id))) return "잠긴 블록은 지울 수 없어요. Notion에서 고쳐 주세요.";
    // 부모마다 잠긴 블록의 차례가 그대로여야 한다(다른 부모끼리는 상관없다).
    const seq = (list: Pin[]) => {
      const m = new Map<string, string[]>();
      for (const p of list) m.set(p.parent, [...(m.get(p.parent) ?? []), p.id]);
      return [...m].map(([k, v]) => `${k}:${v.join(",")}`).sort().join("|");
    };
    const firsts = new Set(now.filter((p) => p.first).map((p) => p.id));
    const same = seq(before.filter((p) => ids.has(p.id))) === seq(now) && before.every((p) => !p.first || !ids.has(p.id) || firsts.has(p.id));
    return same ? null : "잠긴 블록(이미지·Notion 전용 블록·열)은 옮기거나 그 앞에 끼워 쓸 수 없어요.";
  };
}
