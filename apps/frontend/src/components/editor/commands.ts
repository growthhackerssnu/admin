import type { MarkType, Node, NodeType, Schema } from "prosemirror-model";
import { NodeSelection, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state";
import { InputRule, inputRules } from "prosemirror-inputrules";
import { canHaveChildren, type EditorFeatures } from "./schema";

// 블록 편집기 명령. 문서는 평평한 블록 목록(doc 또는 column 안)이고 하위 블록은 depth로 나타낸다(schema.ts).

export const isContainer = (n: Node) => n.type.name === "doc" || n.type.name === "column";

export type BlockRef = { node: Node; pos: number; index: number; container: Node; containerStart: number };

/** 커서(또는 고른 블록)가 있는 맨 위 블록 */
export function currentBlock(state: EditorState): BlockRef | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.isBlock) {
    const $p = sel.$from;
    if (isContainer($p.parent)) return { node: sel.node, pos: sel.from, index: $p.index(), container: $p.parent, containerStart: $p.start() };
  }
  const { $from } = sel;
  for (let d = $from.depth; d > 0; d--) {
    if (isContainer($from.node(d - 1)))
      return { node: $from.node(d), pos: $from.before(d), index: $from.index(d - 1), container: $from.node(d - 1), containerStart: $from.start(d - 1) };
  }
  return null;
}

const depthOf = (n: Node) => (n.attrs.depth as number | undefined) ?? 0;

/** index 블록과 그 하위 블록들의 끝(다음 형제 위치) */
export function subtreeEnd(container: Node, index: number): number {
  const d = depthOf(container.child(index));
  let j = index + 1;
  while (j < container.childCount && depthOf(container.child(j)) > d) j++;
  return j;
}

function posOf(container: Node, start: number, index: number): number {
  let pos = start;
  for (let i = 0; i < index; i++) pos += container.child(i).nodeSize;
  return pos;
}

function shiftDepth(tr: Transaction, b: BlockRef, by: number): Transaction {
  const end = subtreeEnd(b.container, b.index);
  let pos = b.pos;
  for (let i = b.index; i < end; i++) {
    const n = b.container.child(i);
    tr.setNodeMarkup(pos, undefined, { ...n.attrs, depth: Math.max(0, depthOf(n) + by) });
    pos += n.nodeSize;
  }
  return tr;
}

export function indent(f: EditorFeatures): Command {
  return (state, dispatch) => {
    if (!f.nesting) return false;
    const b = currentBlock(state);
    if (!b) return false;
    const d = depthOf(b.node);
    let i = b.index - 1;
    while (i >= 0 && depthOf(b.container.child(i)) > d) i--;
    const prev = i >= 0 ? b.container.child(i) : null;
    if (!prev || depthOf(prev) !== d || !canHaveChildren(prev, f)) return true; // 못 들이면 아무것도 안 함(포커스는 그대로)
    dispatch?.(shiftDepth(state.tr, b, 1));
    return true;
  };
}

export function outdent(f: EditorFeatures): Command {
  return (state, dispatch) => {
    if (!f.nesting) return false;
    const b = currentBlock(state);
    if (!b || depthOf(b.node) === 0) return !!f.nesting && !!b;
    dispatch?.(shiftDepth(state.tr, b, -1));
    return true;
  };
}

/** 블록(하위 블록째)을 위·아래 형제와 자리 바꾸기 */
export function moveBlock(dir: -1 | 1, at?: number): Command {
  return (state, dispatch) => {
    let b = currentBlock(state);
    if (at !== undefined) {
      const $p = state.doc.resolve(at);
      if (!isContainer($p.parent)) return false;
      b = { node: $p.nodeAfter!, pos: at, index: $p.index(), container: $p.parent, containerStart: $p.start() };
    }
    if (!b) return false;
    const { container: c, index } = b;
    const d = depthOf(b.node);
    const end = subtreeEnd(c, index);
    let from: number, to: number, insertAt: number;
    if (dir < 0) {
      let i = index - 1;
      while (i >= 0 && depthOf(c.child(i)) > d) i--;
      if (i < 0 || depthOf(c.child(i)) !== d) return false;
      from = posOf(c, b.containerStart, index);
      to = posOf(c, b.containerStart, end);
      insertAt = posOf(c, b.containerStart, i);
    } else {
      if (end >= c.childCount || depthOf(c.child(end)) !== d) return false;
      const nextEnd = subtreeEnd(c, end);
      from = posOf(c, b.containerStart, index);
      to = posOf(c, b.containerStart, end);
      insertAt = posOf(c, b.containerStart, nextEnd) - (to - from);
    }
    if (!dispatch) return true;
    const slice = state.doc.slice(from, to);
    const offset = state.selection.from - from;
    const tr = state.tr.delete(from, to).insert(insertAt, slice.content);
    const sel = insertAt + Math.max(0, Math.min(offset, to - from - 1));
    try {
      tr.setSelection(state.selection instanceof NodeSelection ? NodeSelection.create(tr.doc, insertAt) : TextSelection.near(tr.doc.resolve(sel)));
    } catch {
      /* 고른 자리를 못 잡으면 그대로 */
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// --- 표 ---

function cellDepth(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "table_cell") return d;
  return null;
}

export function moveCell(schema: Schema, dir: "next" | "prev" | "down"): Command {
  return (state, dispatch) => {
    const depth = cellDepth(state);
    if (depth === null) return false;
    const { $from } = state.selection;
    const table = $from.node(depth - 2);
    const tablePos = $from.before(depth - 2);
    const row = $from.index(depth - 2);
    const col = $from.index(depth - 1);
    const width = table.child(row).childCount;
    let r = row;
    let c = col;
    if (dir === "next") c + 1 < width ? c++ : ((c = 0), r++);
    else if (dir === "prev") c > 0 ? c-- : ((c = width - 1), r--);
    else r++;
    if (r < 0) return true;
    if (!dispatch) return true;
    let tr = state.tr;
    if (r >= table.childCount) {
      const cells = Array.from({ length: width }, () => schema.nodes.table_cell!.create());
      tr = tr.insert(tablePos + table.nodeSize - 1, schema.nodes.table_row!.create(null, cells));
    }
    const t = tr.doc.nodeAt(tablePos)!;
    let pos = tablePos + 1;
    for (let i = 0; i < r; i++) pos += t.child(i).nodeSize;
    pos += 1;
    for (let i = 0; i < c; i++) pos += t.child(r).child(i).nodeSize;
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
    return true;
  };
}

// 표 칸 맨 앞 Backspace: 표가 비었으면 표를, 빈 행 첫 칸이면 행을 지운다. 그 밖엔 칸끼리 합치지 않는다.
export function deleteEmptyRowOrTable(schema: Schema): Command {
  return (state, dispatch) => {
    const depth = cellDepth(state);
    const { $from, empty } = state.selection;
    if (depth === null || !empty || $from.parentOffset > 0) return false;
    const table = $from.node(depth - 2);
    const row = $from.node(depth - 1);
    const rowIndex = $from.index(depth - 2);
    if (table.textContent === "") {
      const pos = $from.before(depth - 2);
      const tr = state.tr.replaceWith(pos, pos + table.nodeSize, schema.nodes.paragraph!.create({ depth: table.attrs.depth }));
      dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
    } else if (row.textContent === "" && $from.index(depth - 1) === 0 && table.childCount > 1) {
      const pos = $from.before(depth - 1);
      const tr = state.tr.delete(pos, pos + row.nodeSize);
      dispatch?.(tr.setSelection(TextSelection.near(tr.doc.resolve(pos), rowIndex ? -1 : 1)));
    }
    return true;
  };
}

// --- Enter·Backspace ---

const LISTS = new Set(["bullet", "numbered", "todo"]);

/** 빈 목록·할 일에서 Enter: 들여 썼으면 내어 쓰고, 아니면 보통 글로. 빈 인용·콜아웃·토글도 보통 글로. */
export function exitEmptyBlock(schema: Schema, f: EditorFeatures): Command {
  return (state, dispatch) => {
    const { $cursor } = state.selection as TextSelection;
    if (!$cursor || $cursor.parent.content.size > 0) return false;
    const n = $cursor.parent;
    const name = n.type.name;
    if (!LISTS.has(name) && !["quote", "callout", "toggle"].includes(name)) return false;
    if (LISTS.has(name) && depthOf(n) > 0) return outdent(f)(state, dispatch);
    dispatch?.(state.tr.setBlockType($cursor.pos, $cursor.pos, schema.nodes.paragraph!, { depth: depthOf(n) }));
    return true;
  };
}

/** Enter로 나누기: 목록·할 일은 같은 종류로 이어 가고, 펼친 토글 끝이면 그 안(하위)에 새 줄, 그 밖은 끝에서 나누면 보통 글. */
export function splitLikeNotion(schema: Schema, f: EditorFeatures): Command {
  return (state, dispatch) => {
    const { $from, $to } = state.selection;
    if (!$from.parent.isTextblock || $from.parent.type.spec.code || !$from.sameParent($to) || !isContainer($from.node(-1))) return false;
    const n = $from.parent;
    const atEnd = $to.parentOffset === n.content.size;
    const d = depthOf(n);
    const isToggle = n.type.name === "toggle" || (n.type.name === "heading" && n.attrs.toggle);
    let type: NodeType = n.type;
    let attrs: Record<string, unknown> = { ...n.attrs, id: null };
    if (isToggle && atEnd && n.attrs.open && f.nesting) [type, attrs] = [schema.nodes.paragraph!, { depth: d + 1 }];
    else if (n.type.name === "todo") attrs = { depth: d, checked: false };
    else if (LISTS.has(n.type.name) || n.type.name === "toggle") attrs = { depth: d };
    else if (atEnd) [type, attrs] = [schema.nodes.paragraph!, { depth: d }];
    if (!dispatch) return true;
    const tr = state.tr;
    if (!state.selection.empty) tr.deleteSelection();
    tr.split(tr.mapping.map($from.pos), 1, [{ type, attrs }]);
    dispatch(tr.scrollIntoView());
    return true;
  };
}

/** 맨 앞 Backspace: 제목·목록 등은 보통 글로, 들여 쓴 보통 글은 내어 쓰기. 그림 설명 맨 앞이면 그림을 고른다. */
export function resetAtStart(schema: Schema, f: EditorFeatures): Command {
  return (state, dispatch) => {
    const { $cursor } = state.selection as TextSelection;
    if (!$cursor || $cursor.parentOffset > 0 || !isContainer($cursor.node(-1))) return false;
    const n = $cursor.parent;
    if (n.type.name === "image") {
      dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, $cursor.before())));
      return true;
    }
    if (n.type.name === "paragraph") return depthOf(n) > 0 ? outdent(f)(state, dispatch) : false;
    if (!n.isTextblock || n.type.spec.code) return false;
    dispatch?.(state.tr.setBlockType($cursor.pos, $cursor.pos, schema.nodes.paragraph!, { depth: depthOf(n), id: null }));
    return true;
  };
}

export function hardBreak(schema: Schema): Command {
  return (state, dispatch) => {
    const br = schema.nodes.hard_break;
    if (!br) return false;
    dispatch?.(state.tr.replaceSelectionWith(br.create()).scrollIntoView());
    return true;
  };
}

/** 공개 소개처럼 "줄 전체 굵게"만 되는 곳: 고른 블록들 전체에 굵게를 켜고 끈다. */
export function toggleWholeBlockMark(type: MarkType): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const ranges: [number, number][] = [];
    state.doc.nodesBetween(from, to, (n, pos) => {
      if (n.isTextblock) ranges.push([pos + 1, pos + n.nodeSize - 1]);
      return !n.isTextblock;
    });
    if (!ranges.length) return false;
    const on = ranges.some(([a, b]) => !state.doc.rangeHasMark(a, b, type) || hasUnmarked(state.doc, a, b, type));
    if (dispatch) {
      const tr = state.tr;
      for (const [a, b] of ranges) on ? tr.addMark(a, b, type.create()) : tr.removeMark(a, b, type);
      dispatch(on ? tr.addStoredMark(type.create()) : tr.removeStoredMark(type));
    }
    return true;
  };
}
function hasUnmarked(doc: Node, a: number, b: number, type: MarkType) {
  let found = false;
  doc.nodesBetween(a, b, (n) => {
    if (n.isText && !type.isInSet(n.marks)) found = true;
  });
  return found;
}

// --- 마크다운 단축 ---

/** 줄 맨 앞 기호로 블록 종류 바꾸기(들여쓰기 단계는 그대로) */
function blockRule(re: RegExp, type: NodeType | undefined, attrs?: (m: RegExpMatchArray) => Record<string, unknown>) {
  if (!type) return null;
  return new InputRule(re, (state, match, start, end) => {
    const $start = state.doc.resolve(start);
    const block = $start.parent;
    if (!isContainer($start.node(-1)) || block.type.spec.code) return null;
    if (!$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), type)) return null;
    return state.tr.delete(start, end).setBlockType(start, start, type, { depth: depthOf(block), ...attrs?.(match) });
  });
}

// **굵게** *기울임* `코드` ~~취소선~~: 닫는 기호를 치는 순간 기호를 지우고 서식을 붙인다.
// 마지막 기호 한 글자는 아직 문서에 없다(start~end에는 앞 글자 + 여는 기호 + 글 + 닫는 기호 나머지).
function markRule(re: RegExp, type: MarkType | undefined, markLen: number) {
  if (!type) return null;
  return new InputRule(re, (state, match, start, end) => {
    const text = match[1]!;
    const s = start + match[0].length - text.length - 2 * markLen;
    if (state.doc.resolve(s).parent.type.spec.code) return null;
    return state.tr.delete(s + markLen + text.length, end).delete(s, s + markLen).addMark(s, s + text.length, type.create()).removeStoredMark(type);
  });
}

function atomRule(re: RegExp, make: () => Node | null, schema: Schema) {
  return new InputRule(re, (state, _m, start) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== schema.nodes.paragraph || !isContainer($start.node(-1))) return null;
    const node = make();
    if (!node) return null;
    const from = $start.before();
    const depth = depthOf($start.parent);
    const tr = state.tr.replaceWith(from, $start.after(), [node.type.create({ ...node.attrs, depth }, node.content), schema.nodes.paragraph!.create({ depth })]);
    return tr.setSelection(TextSelection.near(tr.doc.resolve(from + tr.doc.nodeAt(from)!.nodeSize + 1)));
  });
}

export function buildInputRules(schema: Schema, f: EditorFeatures, calloutIcon: unknown) {
  const N = schema.nodes;
  const M = schema.marks;
  const levels = f.headingLevels ?? 3;
  const has = (b: string) => f.blocks.includes(b as never);
  const rules = [
    has("heading") && blockRule(new RegExp(`^(#{1,${levels}})\\s$`), N.heading, (m) => ({ level: m[1]!.length })),
    has("bullet") && blockRule(/^[-*+]\s$/, N.bullet),
    has("numbered") && blockRule(/^(\d+)[.)]\s$/, N.numbered, (m) => (m[1] !== "1" ? { start: Number(m[1]) } : {})),
    has("todo") && blockRule(/^\[(x|X| )?\]\s$/, N.todo, (m) => ({ checked: m[1]?.toLowerCase() === "x" })),
    // Notion처럼 "> "는 토글(토글이 없는 곳은 인용), 인용은 '" '
    has("toggle") ? blockRule(/^>\s$/, N.toggle) : has("quote") && blockRule(/^>\s$/, N.quote),
    has("quote") && blockRule(/^"\s$/, N.quote),
    has("callout") && blockRule(/^!>\s$/, N.callout, () => ({ icon: calloutIcon })),
    has("code_block") && blockRule(/^```$/, N.code_block),
    has("divider") && atomRule(/^---$/, () => N.divider!.create(), schema),
    markRule(/(?:^|[^*])\*\*([^*]+)\*\*$/, M.bold, 2),
    markRule(/(?:^|[^*])\*([^*\s][^*]*)\*$/, M.italic, 1),
    markRule(/(?:^|[^`])`([^`]+)`$/, M.code, 1),
    markRule(/(?:^|[^~])~~([^~]+)~~$/, M.strike, 2),
  ].filter((r): r is InputRule => !!r);
  return inputRules({ rules });
}
