import type { Mark, Node } from "prosemirror-model";
import type { Root, RootContent, PhrasingContent, ListItem, List, TableRow, Paragraph } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toMarkdown } from "mdast-util-to-markdown";
import { gfmFromMarkdown, gfmToMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { createSchema, type EditorFeatures } from "../components/editor/schema";

// 퀘스트 본문(GFM 마크다운 글) ↔ 블록 편집기 문서 어댑터. 저장 형식은 그대로 마크다운이다(hr.quest_drafts.body).
// 편집기가 다룰 수 없는 마크다운 블록(HTML, 각주, 여러 문단 인용, 글 사이에 낀 그림 등)은 원래 글 조각을 그대로
// 품은 잠긴 블록(kept)이 되고, 저장할 때 그 조각을 손대지 않고 다시 넣는다.
// 고치면 문서 전체를 다시 마크다운으로 쓰므로 표기만 정리될 수 있다(* 목록 → -, __굵게__ → **굵게** 등). 뜻·화면은 같다.

export const features: EditorFeatures = {
  blocks: ["paragraph", "heading", "bullet", "numbered", "todo", "quote", "code_block", "divider", "image", "table", "kept"],
  marks: ["bold", "italic", "strike", "code", "link"],
  nesting: true,
  parents: ["bullet", "numbered", "todo"],
  hardBreak: true,
  headingLevels: 6,
  headingTag: 1,
  imageCaption: false,
};
export const schema = createSchema(features);
const N = schema.nodes;
const M = schema.marks;

class Unsupported extends Error {}

const parse = (md: string) => fromMarkdown(md, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

// --- 마크다운 → 문서 ---

function inline(children: PhrasingContent[], marks: readonly Mark[] = []): Node[] {
  const out: Node[] = [];
  for (const c of children) {
    if (c.type === "text") {
      if (c.value) out.push(schema.text(c.value, marks));
    } else if (c.type === "strong") out.push(...inline(c.children, M.bold!.create().addToSet(marks)));
    else if (c.type === "emphasis") out.push(...inline(c.children, M.italic!.create().addToSet(marks)));
    else if (c.type === "delete") out.push(...inline(c.children, M.strike!.create().addToSet(marks)));
    else if (c.type === "inlineCode") {
      if (c.value) out.push(schema.text(c.value, M.code!.create().addToSet(marks)));
    } else if (c.type === "link") out.push(...inline(c.children, M.link!.create({ href: c.url, title: c.title ?? null }).addToSet(marks)));
    else if (c.type === "break") out.push(N.hard_break!.create(null, null, marks));
    else throw new Unsupported(c.type);
  }
  return out;
}

function onlyImage(p: Paragraph) {
  const kids = p.children.filter((c) => !(c.type === "text" && !c.value.trim()));
  return kids.length === 1 && kids[0]!.type === "image" ? kids[0] : null;
}

function listItems(list: List, depth: number, md: string): Node[] {
  return list.children.flatMap((item: ListItem, i) => {
    const [first, ...rest] = item.children;
    const head = first?.type === "paragraph" ? first : null;
    const type = list.ordered ? N.numbered! : item.checked !== null && item.checked !== undefined ? N.todo! : N.bullet!;
    const attrs: Record<string, unknown> = { depth, spread: !!(list.spread || item.spread) };
    if (type === N.todo) attrs.checked = !!item.checked;
    if (type === N.numbered && i === 0 && list.start !== null && list.start !== undefined && list.start !== 1) attrs.start = list.start;
    return [type.create(attrs, head ? inline(head.children) : []), ...blocks(head ? rest : item.children, depth + 1, md)];
  });
}

function block(c: RootContent, depth: number, md: string): Node[] {
  switch (c.type) {
    case "paragraph": {
      const img = onlyImage(c);
      if (img && img.type === "image") return [N.image!.create({ depth, url: img.url, alt: img.alt ?? null, title: img.title ?? null })];
      return [N.paragraph!.create({ depth }, inline(c.children))];
    }
    case "heading":
      return [N.heading!.create({ depth, level: c.depth }, inline(c.children))];
    case "thematicBreak":
      return [N.divider!.create({ depth })];
    case "code":
      if (c.meta) throw new Unsupported("code meta");
      return [N.code_block!.create({ depth, language: c.lang ?? null }, c.value ? schema.text(c.value) : null)];
    case "blockquote":
      if (c.children.length !== 1 || c.children[0]!.type !== "paragraph") throw new Unsupported("blockquote");
      return [N.quote!.create({ depth }, inline(c.children[0].children))];
    case "list":
      return listItems(c, depth, md);
    case "table":
      return [
        N.table!.create(
          { depth, header: true, align: c.align?.some(Boolean) ? c.align : null },
          c.children.map((row: TableRow) => N.table_row!.create(null, row.children.map((cell) => N.table_cell!.create(null, inline(cell.children))))),
        ),
      ];
    default:
      throw new Unsupported(c.type);
  }
}

const KEPT_REASON: Record<string, string> = {
  html: "HTML이 든 부분이라 마크다운으로만 고칠 수 있어요",
  footnoteDefinition: "각주는 마크다운으로만 고칠 수 있어요",
  definition: "링크 정의는 마크다운으로만 고칠 수 있어요",
};

function blocks(children: RootContent[], depth: number, md: string): Node[] {
  return children.flatMap((c) => {
    try {
      return block(c, depth, md);
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e;
      const raw = md.slice(c.position!.start.offset!, c.position!.end.offset!);
      return [N.kept!.create({ depth, label: "마크다운", reason: KEPT_REASON[e.message] ?? "이 부분은 마크다운으로만 고칠 수 있어요", data: raw })];
    }
  });
}

export function toDoc(md: string): Node {
  const nodes = blocks(parse(md).children, 0, md);
  return N.doc!.create(null, nodes.length ? nodes : [N.paragraph!.create()]);
}

// --- 문서 → 마크다운 ---

type Run = { node: PhrasingContent | null; text: string; marks: readonly Mark[] };
const ORDER = ["link", "bold", "italic", "strike"] as const;

function phrasing(node: Node): PhrasingContent[] {
  const runs: Run[] = [];
  node.forEach((c) => runs.push({ node: c.type === N.hard_break ? { type: "break" } : null, text: c.text ?? "", marks: c.marks }));
  return group(runs, 0);
}

// 같은 서식이 이어지는 글을 한 묶음으로 감싼다(**a****b** 대신 **ab**).
function group(runs: Run[], level: number): PhrasingContent[] {
  if (level >= ORDER.length) {
    return runs.map((r) => r.node ?? (r.marks.some((m) => m.type === M.code) ? { type: "inlineCode", value: r.text } : { type: "text", value: r.text }));
  }
  const name = ORDER[level]!;
  const markOf = (r: Run) => r.marks.find((m) => m.type.name === name);
  const out: PhrasingContent[] = [];
  let i = 0;
  while (i < runs.length) {
    const m = markOf(runs[i]!);
    let j = i + 1;
    while (j < runs.length && (m ? !!markOf(runs[j]!)?.eq(m) : !markOf(runs[j]!))) j++;
    const inner = group(runs.slice(i, j), level + 1);
    if (!m) out.push(...inner);
    else if (name === "link") out.push({ type: "link", url: m.attrs.href as string, title: (m.attrs.title as string | null) ?? null, children: inner });
    else out.push({ type: name === "bold" ? "strong" : name === "italic" ? "emphasis" : "delete", children: inner } as PhrasingContent);
    i = j;
  }
  return out;
}

type Item = { node: Node; children: Item[] };

function tree(doc: Node): Item[] {
  const root: Item[] = [];
  const stack: { depth: number; item: Item }[] = [];
  doc.forEach((node) => {
    const depth = (node.attrs.depth as number) ?? 0;
    const item = { node, children: [] };
    while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
    (stack[stack.length - 1]?.item.children ?? root).push(item);
    stack.push({ depth, item });
  });
  return root;
}

const LIST = new Set(["bullet", "numbered", "todo"]);

function toMdast(items: Item[]): RootContent[] {
  const out: RootContent[] = [];
  let list: List | null = null;
  for (const { node: n, children } of items) {
    const name = n.type.name;
    if (LIST.has(name)) {
      const ordered = name === "numbered";
      if (!list || list.ordered !== ordered) {
        list = { type: "list", ordered, start: ordered ? ((n.attrs.start as number | null) ?? 1) : null, spread: false, children: [] };
        out.push(list);
      }
      const spread = !!n.attrs.spread;
      if (spread) list.spread = true;
      list.children.push({
        type: "listItem",
        spread,
        checked: name === "todo" ? !!n.attrs.checked : null,
        children: [...(n.content.size || !children.length ? [{ type: "paragraph" as const, children: phrasing(n) }] : []), ...(toMdast(children) as ListItem["children"])],
      });
      continue;
    }
    list = null;
    if (name === "paragraph") {
      if (n.content.size) out.push({ type: "paragraph", children: phrasing(n) });
    } else if (name === "heading") out.push({ type: "heading", depth: n.attrs.level as 1, children: phrasing(n) });
    else if (name === "quote") out.push({ type: "blockquote", children: [{ type: "paragraph", children: phrasing(n) }] });
    else if (name === "code_block") out.push({ type: "code", lang: (n.attrs.language as string | null) ?? null, meta: null, value: n.textContent });
    else if (name === "divider") out.push({ type: "thematicBreak" });
    else if (name === "image")
      out.push({ type: "paragraph", children: [{ type: "image", url: n.attrs.url as string, alt: (n.attrs.alt as string | null) ?? "", title: (n.attrs.title as string | null) ?? null }] });
    else if (name === "table") {
      const rows: TableRow[] = [];
      n.forEach((row) => {
        const cells: TableRow["children"] = [];
        row.forEach((cell) => cells.push({ type: "tableCell", children: phrasing(cell) }));
        rows.push({ type: "tableRow", children: cells });
      });
      out.push({ type: "table", align: (n.attrs.align as ("left" | "right" | "center" | null)[] | null) ?? rows[0]!.children.map(() => null), children: rows });
    } else if (name === "kept") out.push({ type: "html", value: n.attrs.data as string });
    // 목록이 아닌 블록 아래의 하위 블록은 마크다운에 둘 곳이 없어 같은 단계로 이어 쓴다(편집기가 만들지 않는다).
    if (children.length) out.push(...toMdast(children));
  }
  return out;
}

export function fromDoc(doc: Node): string {
  const root: Root = { type: "root", children: toMdast(tree(doc)) };
  if (!root.children.length) return "";
  return toMarkdown(root, { extensions: [gfmToMarkdown()], bullet: "-", listItemIndent: "one", rule: "-", fences: true, emphasis: "*", strong: "*" });
}
