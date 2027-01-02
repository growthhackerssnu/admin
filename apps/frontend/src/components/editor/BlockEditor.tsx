import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { Bold, Code, ImagePlus, Italic, Link as LinkIcon, Lock, Strikethrough, Underline } from "lucide-react";
import type { MarkType, Node, Schema } from "prosemirror-model";
import { EditorState, Plugin, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView, type NodeView } from "prosemirror-view";
import { baseKeymap, chainCommands, exitCode, newlineInCode, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, redo, undo } from "prosemirror-history";
import { undoInputRule } from "prosemirror-inputrules";
import { gapCursor } from "prosemirror-gapcursor";
import "prosemirror-view/style/prosemirror.css";
import "prosemirror-gapcursor/style/gapcursor.css";
import { canHaveChildren, isSafeHref, type EditorFeatures } from "./schema";
import {
  buildInputRules,
  deleteEmptyRowOrTable,
  exitEmptyBlock,
  hardBreak,
  indent,
  isContainer,
  moveBlock,
  moveCell,
  outdent,
  resetAtStart,
  splitLikeNotion,
  toggleWholeBlockMark,
} from "./commands";
import "./BlockEditor.css";

// Notion 같은 블록 편집기(ProseMirror). 저장 형식은 모른다 — 어댑터가 만든 문서(initialDoc)를 고치고 onChange로 돌려준다.
// Enter 새 블록, Tab·Shift+Tab 들여쓰기(nesting), "# "·"- "·"1. "·"[] "·"> "·"```"·"---" 단축, "/" 블록 메뉴,
// 글을 고르면 서식 막대, ⌘⇧↑↓ 블록 옮기기, 토글 접기·펼치기. kept 블록은 renderKept로 그리고 고칠 수 없다.
// 한글 입력: 조합 중엔 "/" 메뉴 키(↑↓ Enter)를 가로채지 않고, 입력 규칙도 조합이 끝난 뒤에만 돈다(ProseMirror 기본).

export type BlockEditorHandle = {
  view: EditorView | null;
  focus: () => void;
  insertImage: (url: string, alt?: string) => void;
};

export type BlockEditorProps = {
  schema: Schema;
  features: EditorFeatures;
  initialDoc: Node;
  onChange?: (doc: Node) => void;
  /** kept 블록 안을 그린다 */
  renderKept?: (node: Node) => ReactNode;
  /** 받지 않을 변경이면 안내 문구 */
  guard?: (doc: Node) => string | null;
  /** 그림 주소 바꾸기(att:… → 서명 URL 등) */
  resolveUrl?: (url: string) => string;
  /** 그림 올리기(붙여넣기·끌어 놓기·"/이미지"). 올린 주소를 돌려준다. 없으면 주소 넣기만 */
  uploadImage?: (file: File) => Promise<string | null>;
  /** 첨부(그림이 아닌 파일)를 올리고 링크로 넣기 */
  uploadFile?: (file: File) => Promise<{ url: string; name: string } | null>;
  /** "줄 전체 굵게"만 되는 형식(공개 소개) */
  wholeBlockBold?: boolean;
  /** 새 콜아웃 아이콘 */
  calloutIcon?: unknown;
  className?: string;
  ariaLabel?: string;
  /** 빈 글 줄 안내 문구(기본 "글을 쓰거나 '/'로 블록 고르기") */
  placeholder?: string;
  autoFocus?: boolean;
  onSave?: () => void;
};

const PLACEHOLDER: Record<string, string> = {
  paragraph: "글을 쓰거나 '/'로 블록 고르기",
  bullet: "목록",
  numbered: "목록",
  todo: "할 일",
  toggle: "토글",
  quote: "인용",
  callout: "콜아웃",
};

// --- 그리기 ---

class KeptView implements NodeView {
  dom: HTMLElement;
  private root;
  constructor(node: Node, render?: (node: Node) => ReactNode) {
    this.dom = document.createElement("div");
    this.dom.className = "ed-kept";
    this.dom.contentEditable = "false";
    if (node.attrs.depth) this.dom.style.setProperty("--depth", String(node.attrs.depth));
    this.root = createRoot(this.dom);
    this.root.render(
      <>
        <span className="ed-kept-badge" title={node.attrs.reason || undefined}>
          <Lock size={12} aria-hidden /> {node.attrs.reason || "여기서 고칠 수 없는 블록"}
        </span>
        {render?.(node) ?? <p className="notion-muted">{node.attrs.label}</p>}
      </>,
    );
  }
  stopEvent() {
    return true;
  }
  ignoreMutation() {
    return true;
  }
  destroy() {
    const root = this.root;
    setTimeout(() => root.unmount());
  }
}

// 이미지 크기·정렬: 주소 끝 "#w=50"(작게)·"#w=75"(보통) + "&a=left"·"&a=right"(없으면 가운데).
// 크기 표시가 없으면 꽉 차게(정렬도 없다). 홈페이지 site.js와 같은 규칙.
type ImageAlign = "left" | "center" | "right";
export type ImageLayout = { width: number; align: ImageAlign };
const IMAGE_SIZES = [
  { label: "작게", width: 50 },
  { label: "보통", width: 75 },
  { label: "꽉 차게", width: 100 },
] as const;
const IMAGE_ALIGNS: { label: string; align: ImageAlign; icon: string }[] = [
  { label: "왼쪽 정렬", align: "left", icon: '<path d="M21 6H3"/><path d="M15 12H3"/><path d="M17 18H3"/>' },
  { label: "가운데 정렬", align: "center", icon: '<path d="M21 6H3"/><path d="M17 12H7"/><path d="M19 18H5"/>' },
  { label: "오른쪽 정렬", align: "right", icon: '<path d="M21 6H3"/><path d="M21 12H9"/><path d="M21 18H7"/>' },
];
const LAYOUT_HASH = /#w=(50|75)(?:&a=(left|right))?$/;
export const imageLayout = (url: string): ImageLayout => {
  const m = LAYOUT_HASH.exec(url);
  return { width: Number(m?.[1] ?? 100), align: (m?.[2] as ImageAlign | undefined) ?? "center" };
};
export const withImageLayout = (url: string, { width, align }: ImageLayout) =>
  url.replace(LAYOUT_HASH, "") + (width < 100 ? `#w=${width}${align === "center" ? "" : `&a=${align}`}` : "");

class ImageView implements NodeView {
  dom: HTMLElement;
  contentDOM?: HTMLElement;
  private img: HTMLImageElement;
  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    resolve: (u: string) => string,
    caption: boolean,
    sizes = false,
  ) {
    this.dom = document.createElement("figure");
    this.dom.className = `notion-image ed-image${node.attrs.depth ? " ed-nested" : ""}`;
    if (node.attrs.depth) this.dom.style.setProperty("--depth", String(node.attrs.depth));
    this.img = document.createElement("img");
    const url = node.attrs.url as string;
    this.img.src = resolve(url);
    const layout = imageLayout(url);
    if (sizes && layout.width < 100) {
      this.dom.style.setProperty("--ed-image-width", `${layout.width}%`);
      this.dom.dataset.align = layout.align;
    }
    this.img.alt = (node.attrs.alt as string) ?? "";
    this.img.contentEditable = "false";
    const tools = document.createElement("span");
    tools.className = "ed-image-tools";
    tools.contentEditable = "false";
    const button = (label: string, icon: string, run: (pos: number) => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = icon;
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const pos = getPos();
        if (pos !== undefined) run(pos);
      });
      tools.append(b);
    };
    const svg = (d: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    // 크기·정렬을 바꾼다. 속성이 바뀌면 ProseMirror가 이 그림을 새로 그린다(update가 없다).
    const setLayout = (change: Partial<ImageLayout>) => {
      const pos = getPos();
      const current = pos === undefined ? null : view.state.doc.nodeAt(pos);
      if (pos === undefined || !current) return;
      const next = { ...imageLayout(current.attrs.url as string), ...change };
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, url: withImageLayout(current.attrs.url as string, next) }));
    };
    const toggle = (label: string, pressed: boolean, content: { text?: string; icon?: string }, run: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = content.text ? "ed-image-size" : "ed-image-align";
      if (content.text) b.textContent = content.text;
      else b.innerHTML = content.icon!;
      b.title = label;
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", String(pressed));
      b.addEventListener("mousedown", (e) => {
        e.preventDefault();
        run();
      });
      tools.append(b);
    };
    if (sizes) {
      for (const size of IMAGE_SIZES)
        toggle(size.label, layout.width === size.width, { text: size.label }, () => setLayout({ width: size.width }));
      // 정렬은 작게·보통일 때만(꽉 차게는 옮길 자리가 없다).
      if (layout.width < 100)
        for (const a of IMAGE_ALIGNS) toggle(a.label, layout.align === a.align, { icon: svg(a.icon) }, () => setLayout({ align: a.align }));
    }
    button("위로", svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>'), (pos) => moveBlock(-1, pos)(view.state, view.dispatch));
    button("아래로", svg('<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>'), (pos) => moveBlock(1, pos)(view.state, view.dispatch));
    button("삭제", svg('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'), (pos) => {
      const n = view.state.doc.nodeAt(pos);
      if (n) view.dispatch(view.state.tr.delete(pos, pos + n.nodeSize));
    });
    this.dom.append(tools, this.img);
    if (caption) {
      this.contentDOM = document.createElement("figcaption");
      this.contentDOM.dataset.placeholder = "설명";
      this.dom.append(this.contentDOM);
    }
  }
  ignoreMutation(m: { type: string; target: globalThis.Node }) {
    return !this.contentDOM?.contains(m.target);
  }
  stopEvent(e: Event) {
    return !!(e.target as HTMLElement).closest?.(".ed-image-tools");
  }
}

// 목록 번호와 접힌 토글 아래 블록 숨기기(평평한 목록이라 화면에서 계산한다).
function blockDecorations() {
  return new Plugin({
    props: {
      decorations(state) {
        const decos: Decoration[] = [];
        const walk = (container: Node, start: number) => {
          const counters: (number | undefined)[] = [];
          let hideBelow = Infinity;
          let pos = start;
          container.forEach((n) => {
            const d = (n.attrs.depth as number | undefined) ?? 0;
            if (d > hideBelow) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: "ed-hidden" }));
            else {
              hideBelow = Infinity;
              counters.length = d + 1;
              if (n.type.name === "numbered") {
                counters[d] = (counters[d] ?? ((n.attrs.start as number | null) ?? 1) - 1) + 1;
                decos.push(Decoration.node(pos, pos + n.nodeSize, { "data-num": String(counters[d]) }));
              } else counters[d] = undefined;
              if ((n.type.name === "toggle" || (n.type.name === "heading" && n.attrs.toggle)) && !n.attrs.open) hideBelow = d;
            }
            if (n.type.name === "columns") {
              let cp = pos + 1;
              n.forEach((col) => {
                walk(col, cp + 1);
                cp += col.nodeSize;
              });
            }
            pos += n.nodeSize;
          });
        };
        walk(state.doc, 0);
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}

function placeholders(paragraph?: string) {
  return new Plugin({
    props: {
      decorations(state) {
        const { $from, empty } = state.selection;
        const p = $from.parent;
        if (!empty || !p.isTextblock || p.content.size || !isContainer($from.node(-1))) return null;
        const text =
          p.type.name === "heading" ? `제목 ${p.attrs.level}` : (p.type.name === "paragraph" && paragraph) || PLACEHOLDER[p.type.name];
        if (!text) return null;
        return DecorationSet.create(state.doc, [Decoration.node($from.before(), $from.after(), { class: "ed-placeholder", "data-placeholder": text })]);
      },
    },
  });
}

// 들여쓰기 단계를 맞추고(부모가 될 수 없는 블록 밑으로 들어가지 않게) 겹친 id를 지운다(블록을 나누면 생길 수 있다).
function normalize(f: EditorFeatures) {
  return new Plugin({
    appendTransaction(trs, _old, state) {
      if (!trs.some((t) => t.docChanged)) return null;
      const tr = state.tr;
      const seen = new Set<string>();
      const walk = (container: Node, start: number) => {
        let prev: { depth: number; parent: boolean } | null = null;
        let pos = start;
        container.forEach((n) => {
          const depth = (n.attrs.depth as number | undefined) ?? 0;
          const max = prev ? prev.depth + (prev.parent ? 1 : 0) : 0;
          const id = n.attrs.id as string | null | undefined;
          const dup = !!id && seen.has(id);
          if (id) seen.add(id);
          const fixed = Math.min(depth, max);
          if (fixed !== depth || dup) tr.setNodeMarkup(pos, undefined, { ...n.attrs, depth: fixed, ...(dup ? { id: null } : {}) });
          prev = { depth: fixed, parent: canHaveChildren(n.attrs.depth === fixed ? n : n.type.create({ ...n.attrs, depth: fixed }), f) };
          if (n.type.name === "columns") {
            let cp = pos + 1;
            n.forEach((col) => {
              walk(col, cp + 1);
              cp += col.nodeSize;
            });
          }
          pos += n.nodeSize;
        });
      };
      walk(state.doc, 0);
      return tr.docChanged ? tr.setMeta("addToHistory", false) : null;
    },
  });
}

// --- "/" 블록 메뉴 ---

type SlashItem = { label: string; hint?: string; words: string; run: (view: EditorView) => void };
type Slash = { from: number; to: number; query: string };

function slashAt(state: EditorState): Slash | null {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || !$cursor.parent.isTextblock || $cursor.parent.type.spec.code || !isContainer($cursor.node(-1))) return null;
  const before = $cursor.parent.textBetween(0, $cursor.parentOffset, undefined, "￼");
  const m = /(?:^|\s)\/([^\s/]{0,12})$/.exec(before);
  return m ? { from: $cursor.pos - m[1]!.length - 1, to: $cursor.pos, query: m[1]! } : null;
}

const isMarkActive = (state: EditorState, type: MarkType) => {
  const { from, to, empty, $from } = state.selection;
  return empty ? !!type.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, type);
};

type Prompt = { kind: "link" | "image"; value: string; at: number };

const BlockEditor = forwardRef<BlockEditorHandle, BlockEditorProps>(function BlockEditor(props, ref) {
  const { schema, features: f } = props;
  const N = schema.nodes;
  const M = schema.marks;
  const mount = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [, setTick] = useState(0);
  const slashIndex = useRef(0);
  const slashDismissed = useRef<number | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);

  const resolve = (u: string) => propsRef.current.resolveUrl?.(u) ?? u;

  // 현재 블록 자리에(빈 줄이면 그 줄을 바꾸고, 아니면 아래에) 블록을 넣는다.
  function insertBlock(view: EditorView, node: Node, at?: number) {
    const state = view.state;
    const $pos = state.doc.resolve(at ?? state.selection.from);
    let d = $pos.depth;
    while (d > 0 && !isContainer($pos.node(d - 1))) d--;
    const block = d > 0 ? $pos.node(d) : null;
    const depth = (block?.attrs.depth as number) ?? 0;
    const made = node.type.create({ ...node.attrs, depth }, node.content);
    const empty = block?.isTextblock && block.content.size === 0;
    const from = d > 0 ? (empty ? $pos.before(d) : $pos.after(d)) : state.doc.content.size;
    const to = d > 0 && empty ? $pos.after(d) : from;
    const tr = state.tr.replaceWith(from, to, [made, N.paragraph!.create({ depth })]);
    const inside = made.type.name === "table" ? from + 3 : made.type.spec.code ? from + 1 : from + made.nodeSize + 1;
    view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(inside))).scrollIntoView());
    view.focus();
  }

  function insertImage(view: EditorView, url: string, alt?: string, at?: number) {
    if (!N.image) return;
    insertBlock(view, N.image.create({ url, alt: alt ?? null }), at);
  }

  async function upload(view: EditorView, files: File[]) {
    const p = propsRef.current;
    for (const file of files) {
      if (file.type.startsWith("image/") && p.uploadImage) {
        const url = await p.uploadImage(file);
        if (url) insertImage(view, url, file.name);
      } else if (p.uploadFile && M.link) {
        const att = await p.uploadFile(file);
        if (att) view.dispatch(view.state.tr.replaceSelectionWith(schema.text(att.name, [M.link.create({ href: att.url })]), false));
      }
    }
  }

  function slashItems(): SlashItem[] {
    const has = (b: string) => f.blocks.includes(b as never);
    const set = (type: string, attrs: Record<string, unknown> = {}) => (view: EditorView) => {
      const { $from } = view.state.selection;
      view.dispatch(view.state.tr.setBlockType($from.pos, $from.pos, N[type]!, { depth: $from.parent.attrs.depth ?? 0, ...attrs }));
      view.focus();
    };
    const levels = f.headingLevels ?? 3;
    const items: (SlashItem | false)[] = [
      { label: "텍스트", words: "text paragraph 문단 본문 글", run: set("paragraph") },
      ...[1, 2, 3, 4].filter((l) => has("heading") && l <= levels).map((l) => ({ label: `제목 ${l}`, hint: "#".repeat(l), words: `h${l} heading 제목${l} 제목`, run: set("heading", { level: l }) })),
      has("bullet") && { label: "글머리 목록", hint: "-", words: "bullet list ul 목록 글머리", run: set("bullet") },
      has("numbered") && { label: "번호 목록", hint: "1.", words: "numbered list ol 번호 목록", run: set("numbered") },
      has("todo") && { label: "할 일", hint: "[]", words: "todo checkbox 할일 체크", run: set("todo") },
      has("toggle") && { label: "토글", hint: ">", words: "toggle 토글 접기", run: set("toggle") },
      has("quote") && { label: "인용", hint: has("toggle") ? '"' : ">", words: "quote 인용 따옴표", run: set("quote") },
      has("callout") && { label: "콜아웃", hint: "!>", words: "callout 콜아웃 강조 안내", run: set("callout", { icon: propsRef.current.calloutIcon ?? null }) },
      !!f.diagram && {
        label: "다이어그램",
        words: "mermaid 머메이드 flowchart 플로우차트 순서도 diagram 다이어그램",
        run: (v) => insertBlock(v, N.code_block!.create({ language: "mermaid" }, schema.text("flowchart LR\n  A[첫 단계] --> B[다음 단계]"))),
      },
      has("code_block") && !f.diagram && { label: "코드", hint: "```", words: "code 코드", run: set("code_block") },
      has("divider") && { label: "구분선", hint: "---", words: "divider hr 구분선 선", run: (v) => insertBlock(v, N.divider!.create()) },
      has("table") && {
        label: "표",
        words: "table 표 테이블",
        run: (v) => insertBlock(v, N.table!.create({ header: true }, [0, 1].map(() => N.table_row!.create(null, [0, 1, 2].map(() => N.table_cell!.create()))))),
      },
      has("image") && {
        label: propsRef.current.uploadImage ? "이미지 올리기" : "이미지 (주소)",
        words: "image 이미지 그림 사진",
        run: (v) => {
          const p = propsRef.current;
          if (!p.uploadImage) return setPrompt({ kind: "image", value: "https://", at: v.state.selection.from });
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          input.onchange = () => void upload(v, [...(input.files ?? [])]);
          input.click();
        },
      },
      has("image") && !!propsRef.current.uploadImage && { label: "이미지 (주소)", words: "image url 이미지 주소 링크", run: (v) => setPrompt({ kind: "image", value: "https://", at: v.state.selection.from }) },
    ];
    return items.filter((i): i is SlashItem => !!i);
  }
  const matchSlash = (q: string) => {
    const query = q.toLowerCase();
    return slashItems().filter((it) => !query || it.label.replace(/\s/g, "").includes(query) || it.label.includes(query) || it.words.includes(query));
  };
  function applySlash(view: EditorView, slash: Slash, item: SlashItem) {
    view.dispatch(view.state.tr.delete(slash.from, slash.to));
    item.run(view);
  }

  useImperativeHandle(ref, () => ({
    get view() {
      return viewRef.current;
    },
    focus: () => viewRef.current?.focus(),
    insertImage: (url, alt) => viewRef.current && insertImage(viewRef.current, url, alt),
  }));

  useLayoutEffect(() => {
    if (!mount.current) return;
    const p = propsRef.current;
    let warned = 0;
    const blocked = (msg: string) => {
      if (Date.now() - warned < 3000) return;
      warned = Date.now();
      void toast.warning(msg);
    };
    const markKeys: Record<string, Command> = {};
    if (M.bold) markKeys["Mod-b"] = p.wholeBlockBold ? toggleWholeBlockMark(M.bold) : toggleMark(M.bold);
    if (M.italic) markKeys["Mod-i"] = toggleMark(M.italic);
    if (M.underline) markKeys["Mod-u"] = toggleMark(M.underline);
    if (M.strike) markKeys["Mod-Shift-s"] = toggleMark(M.strike);
    if (M.code) markKeys["Mod-e"] = toggleMark(M.code);
    const view = new EditorView(
      { mount: mount.current },
      {
        state: EditorState.create({
          doc: p.initialDoc,
          plugins: [
            history(),
            buildInputRules(schema, f, p.calloutIcon ?? null),
            keymap({
              Enter: chainCommands(moveCell(schema, "down"), newlineInCode, exitEmptyBlock(schema, f), splitLikeNotion(schema, f)),
              "Mod-Enter": exitCode,
              "Shift-Enter": chainCommands(newlineInCode, hardBreak(schema), splitLikeNotion(schema, f)),
              Backspace: chainCommands(undoInputRule, deleteEmptyRowOrTable(schema), resetAtStart(schema, f)),
              Tab: chainCommands(moveCell(schema, "next"), indent(f)),
              "Shift-Tab": chainCommands(moveCell(schema, "prev"), outdent(f)),
              "Mod-Shift-ArrowUp": moveBlock(-1),
              "Mod-Shift-ArrowDown": moveBlock(1),
              ...markKeys,
              "Mod-z": undo,
              "Mod-Shift-z": redo,
              "Mod-y": redo,
              "Mod-s": () => {
                propsRef.current.onSave?.();
                return true;
              },
            }),
            keymap(baseKeymap),
            gapCursor(),
            placeholders(props.placeholder),
            blockDecorations(),
            normalize(f),
            new Plugin({
              filterTransaction(tr) {
                if (!tr.docChanged || !propsRef.current.guard) return true;
                const msg = propsRef.current.guard(tr.doc);
                if (msg) blocked(msg);
                return !msg;
              },
            }),
          ],
        }),
        nodeViews: {
          kept: (node) => new KeptView(node, propsRef.current.renderKept),
          ...(N.image ? { image: (node, v, getPos) => new ImageView(node, v, getPos, resolve, !!f.imageCaption, !!f.imageSizes) } : {}),
        },
        attributes: { class: `ed-surface ${p.className ?? ""}`, spellcheck: "false", ...(p.ariaLabel ? { "aria-label": p.ariaLabel } : {}) },
        handleKeyDown(v, e) {
          // 한글 조합 중(Enter·방향키가 조합을 끝내는 키일 때)에는 메뉴가 가로채지 않는다.
          if (e.isComposing || v.composing || e.keyCode === 229) return false;
          const slash = slashAt(v.state);
          if (!slash || slashDismissed.current === slash.from) return false;
          const items = matchSlash(slash.query);
          if (!items.length) return false;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            slashIndex.current = (slashIndex.current + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
            setTick((n) => n + 1);
            return true;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            applySlash(v, slash, items[Math.min(slashIndex.current, items.length - 1)]!);
            return true;
          }
          if (e.key === "Escape") {
            slashDismissed.current = slash.from;
            setTick((n) => n + 1);
            return true;
          }
          return false;
        },
        handlePaste(v, e) {
          const files = [...(e.clipboardData?.files ?? [])];
          if (!files.length || (!propsRef.current.uploadImage && !propsRef.current.uploadFile)) return false;
          void upload(v, files);
          return true;
        },
        handleDrop(v, e) {
          const files = [...((e as DragEvent).dataTransfer?.files ?? [])];
          if (!files.length || (!propsRef.current.uploadImage && !propsRef.current.uploadFile)) return false;
          e.preventDefault();
          void upload(v, files);
          return true;
        },
        handleDOMEvents: {
          // 할 일 체크 상자, 토글 화살표
          mousedown(v, e) {
            const target = e.target as HTMLElement;
            const check = target.closest?.("input.ed-check");
            const toggle = target.closest?.(".ed-toggle-btn");
            if (!check && !toggle) return false;
            e.preventDefault();
            const holder = (check ?? toggle)!.nextElementSibling!;
            const $pos = v.state.doc.resolve(v.posAtDOM(holder, 0));
            const n = $pos.parent;
            const tr: Transaction = v.state.tr;
            if (check && n.type.name === "todo") tr.setNodeMarkup($pos.before(), undefined, { ...n.attrs, checked: !n.attrs.checked });
            else if (toggle) tr.setNodeMarkup($pos.before(), undefined, { ...n.attrs, open: !n.attrs.open });
            else return true;
            v.dispatch(tr);
            return true;
          },
        },
        dispatchTransaction(tr) {
          view.updateState(view.state.apply(tr));
          const slash = slashAt(view.state);
          if (!slash || slash.from !== slashDismissed.current) slashDismissed.current = null;
          if (tr.docChanged) {
            slashIndex.current = 0;
            propsRef.current.onChange?.(view.state.doc);
          }
          setTick((n) => n + 1);
        },
      },
    );
    viewRef.current = view;
    if (p.autoFocus) view.focus();
    setTick((n) => n + 1);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 문서·형식이 바뀌면 새로 만든다(어댑터가 key로 다시 그리는 것이 보통).
  }, [schema, props.initialDoc]);

  const view = viewRef.current;
  const box = wrap.current?.getBoundingClientRect();
  const at = (pos: number) => {
    const c = view!.coordsAtPos(Math.min(pos, view!.state.doc.content.size));
    return { left: Math.max(0, c.left - (box?.left ?? 0)), top: c.bottom - (box?.top ?? 0) + 6, above: c.top - (box?.top ?? 0) - 6 };
  };

  const slash = view && view.hasFocus() ? slashAt(view.state) : null;
  const items = slash && slash.from !== slashDismissed.current ? matchSlash(slash.query) : [];
  const sel = view?.state.selection;
  const inText = !!sel && sel instanceof TextSelection && !sel.empty && !sel.$from.parent.type.spec.code;
  const showBubble = !!view && inText && (view.hasFocus() || prompt?.kind === "link") && Object.keys(M).length > 0;

  function applyPrompt() {
    const v = viewRef.current!;
    const value = (prompt?.value ?? "").trim();
    if (prompt?.kind === "image") {
      if (!/^https?:\/\/\S+$/.test(value)) return void toast.error("http:// 또는 https://로 시작하는 그림 주소를 넣어 주세요.");
      setPrompt(null);
      insertImage(v, value, undefined, prompt.at);
      return;
    }
    if (value && !isSafeHref(value)) return void toast.error("http:// 또는 https://로 시작하고 공백이 없는 주소만 링크로 걸 수 있어요.");
    const { from, to } = v.state.selection;
    const tr = v.state.tr.removeMark(from, to, M.link!);
    v.dispatch(value ? tr.addMark(from, to, M.link!.create({ href: value })) : tr);
    setPrompt(null);
    v.focus();
  }

  const markButton = (type: MarkType | undefined, Icon: typeof Bold, label: string, keys: string) =>
    type && (
      <button
        type="button"
        className={`ed-bubble-btn${view && isMarkActive(view.state, type) ? " is-active" : ""}`}
        aria-label={label}
        title={`${label} (${keys})`}
        onMouseDown={(e) => {
          e.preventDefault();
          (props.wholeBlockBold && type === M.bold ? toggleWholeBlockMark(type) : toggleMark(type))(view!.state, view!.dispatch);
        }}
      >
        <Icon size={15} />
      </button>
    );

  const promptBox = prompt && view && (
    <div
      className="ed-pop ed-bubble"
      style={prompt.kind === "link" && sel ? { left: at(sel.from).left, top: at(sel.from).above, transform: "translateY(-100%)" } : { left: at(prompt.at).left, top: at(prompt.at).top }}
    >
      {prompt.kind === "image" && <ImagePlus size={15} className="ed-prompt-icon" />}
      <input
        className="ed-link-input"
        autoFocus
        value={prompt.value}
        aria-label={prompt.kind === "link" ? "링크 주소" : "그림 주소"}
        onChange={(e) => setPrompt({ ...prompt, value: e.target.value })}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            applyPrompt();
          }
          if (e.key === "Escape") {
            setPrompt(null);
            view.focus();
          }
        }}
        onBlur={() => setPrompt(null)}
      />
    </div>
  );

  return (
    <div className="ed-wrap" ref={wrap}>
      <div ref={mount} />
      {view && slash && items.length > 0 && (
        <div className="ed-pop ed-slash" role="listbox" aria-label="블록 종류" style={{ left: at(slash.from).left, top: at(slash.from).top }}>
          {items.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="option"
              aria-selected={i === Math.min(slashIndex.current, items.length - 1)}
              className="ed-slash-item"
              onMouseDown={(e) => {
                e.preventDefault();
                applySlash(view, slash, item);
              }}
            >
              <span>{item.label}</span>
              {item.hint && <kbd>{item.hint}</kbd>}
            </button>
          ))}
        </div>
      )}
      {showBubble && !prompt && sel && (
        <div className="ed-pop ed-bubble" style={{ left: at(sel.from).left, top: at(sel.from).above, transform: "translateY(-100%)" }}>
          {markButton(M.bold, Bold, "굵게", "⌘B")}
          {markButton(M.italic, Italic, "기울임", "⌘I")}
          {markButton(M.underline, Underline, "밑줄", "⌘U")}
          {markButton(M.strike, Strikethrough, "취소선", "⌘⇧S")}
          {markButton(M.code, Code, "코드", "⌘E")}
          {M.link && (
            <button
              type="button"
              className={`ed-bubble-btn${isMarkActive(view.state, M.link) ? " is-active" : ""}`}
              aria-label="링크"
              title="링크"
              onMouseDown={(e) => {
                e.preventDefault();
                if (view.state.doc.rangeHasMark(sel.from, sel.to, M.link!)) view.dispatch(view.state.tr.removeMark(sel.from, sel.to, M.link!));
                else setPrompt({ kind: "link", value: "https://", at: sel.from });
              }}
            >
              <LinkIcon size={15} />
            </button>
          )}
        </div>
      )}
      {promptBox}
    </div>
  );
});

export default BlockEditor;
