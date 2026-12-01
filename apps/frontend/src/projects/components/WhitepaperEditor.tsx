import { AppButton as Button } from "@/components/ui/app-button";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Alert, App as AntApp, Modal } from "antd";
import { Bold, Code, Italic, Link2, Lock } from "lucide-react";
import type { MarkType, Node, NodeType } from "prosemirror-model";
import { EditorState, Plugin, TextSelection, type Command } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView, type NodeView } from "prosemirror-view";
import { baseKeymap, chainCommands, setBlockType, splitBlockAs, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule } from "prosemirror-inputrules";
import { gapCursor } from "prosemirror-gapcursor";
import "prosemirror-view/style/prosemirror.css";
import "prosemirror-gapcursor/style/gapcursor.css";
import { getWhitepaperBody, saveWhitepaperBody, type WhitepaperBlock, type WhitepaperBody } from "../api";
import { fromDoc, keptLabels, SAFE_HREF, schema, toDoc } from "../lib/whitepaperDoc";
import { NotionBlocks } from "./NotionBlocks";
import "./WhitepaperEditor.css";

// 백서 본문을 읽기 화면 그대로 고치는 편집기(프로젝트 상세에서 [편집]을 누르면 lazy로 불러온다).
// ProseMirror로 Notion 맨 위 블록 하나 = 맨 위 노드 하나인 평평한 문서를 고친다(lib/whitepaperDoc.ts).
// Enter 새 블록, "# "·"- "·"1. "·"[] "·"> " 같은 마크다운 단축, "/" 블록 메뉴, 글자 선택 시 서식 막대.
// Notion에서만 고칠 수 있는 블록(이미지·토글·열 …)은 읽기 화면처럼 그려지지만 고치거나 지우거나 옮길 수 없다 —
// 그런 변경은 받지 않는다. 저장은 서버가 바뀐 구간만 Notion에 쓰고, 편집 중 Notion에서 바뀌었으면 거절한다.

const N = schema.nodes;
const M = schema.marks;
const LIST_TYPES = new Set([N.bullet, N.numbered, N.todo]);

const PLACEHOLDER: Record<string, string> = {
  paragraph: "글을 쓰거나 '/'로 블록 고르기",
  bullet: "목록",
  numbered: "목록",
  todo: "할 일",
  quote: "인용",
  callout: "콜아웃",
};
const HEADING_PLACEHOLDER = ["", "제목 1", "제목 2", "제목 3"];

// --- 명령 ---

function cellDepth(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === N.table_cell) return d;
  return null;
}

// 표 칸 이동. dRow·dCol로 옆 칸, 표 끝을 넘으면 같은 칸 수의 빈 행을 붙인다.
function moveCell(dir: "next" | "prev" | "down"): Command {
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
      const cells = Array.from({ length: width }, () => N.table_cell!.create());
      tr = tr.insert(tablePos + table.nodeSize - 1, N.table_row!.create(null, cells));
    }
    // 칸 r,c의 글 시작 위치
    const t = tr.doc.nodeAt(tablePos)!;
    let pos = tablePos + 1;
    for (let i = 0; i < r; i++) pos += t.child(i).nodeSize;
    pos += 1;
    for (let i = 0; i < c; i++) pos += t.child(r).child(i).nodeSize;
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
    return true;
  };
}

// 표 칸 맨 앞에서 Backspace: 표 전체가 비었으면 표를, 행 첫 칸에서 그 행이 비었으면 행을 지운다.
// 그 밖엔 아무것도 하지 않는다(칸끼리·표 밖과 합치지 않는다).
const deleteEmptyRowOrTable: Command = (state, dispatch) => {
  const depth = cellDepth(state);
  const { $from, empty } = state.selection;
  if (depth === null || !empty || $from.parentOffset > 0) return false;
  const table = $from.node(depth - 2);
  const row = $from.node(depth - 1);
  const rowIndex = $from.index(depth - 2);
  if (table.textContent === "") {
    const pos = $from.before(depth - 2);
    const tr = state.tr.replaceWith(pos, pos + table.nodeSize, N.paragraph!.create());
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
  } else if (row.textContent === "" && $from.index(depth - 1) === 0 && table.childCount > 1) {
    const pos = $from.before(depth - 1);
    const tr = state.tr.delete(pos, pos + row.nodeSize);
    dispatch?.(tr.setSelection(TextSelection.near(tr.doc.resolve(pos), rowIndex ? -1 : 1)));
  }
  return true;
};

// 빈 목록·할 일·인용·콜아웃에서 Enter → 보통 글로(Notion처럼).
const exitEmptyBlock: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parent.content.size > 0) return false;
  const t = $cursor.parent.type;
  if (!LIST_TYPES.has(t) && t !== N.quote && t !== N.callout) return false;
  return setBlockType(N.paragraph!)(state, dispatch);
};

// 맨 앞에서 Backspace → 제목·목록 등을 보통 글로(Notion처럼). 보통 글이면 다음 명령(앞 블록과 합치기)으로.
const resetToParagraph: Command = (state, dispatch) => {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || $cursor.parentOffset > 0) return false;
  const t = $cursor.parent.type;
  if (t === N.paragraph || t === N.table_cell || !$cursor.parent.isTextblock) return false;
  return setBlockType(N.paragraph!)(state, dispatch);
};

// Enter로 나눌 때 목록·할 일은 같은 종류, 그 밖은 끝에서 나누면 보통 글.
const splitLikeNotion = splitBlockAs((node, atEnd) => {
  if (node.type === N.todo) return { type: N.todo!, attrs: { checked: false } };
  if (LIST_TYPES.has(node.type)) return { type: node.type };
  return atEnd ? { type: N.paragraph! } : null;
});

const hardBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(N.hard_break!.create()).scrollIntoView());
  return true;
};

// --- 입력 규칙(마크다운 단축) ---

// **굵게** *기울임* `코드`: 닫는 기호를 치는 순간 기호를 지우고 서식을 붙인다. match[1]은 기호 안 글.
// 마지막 기호 한 글자는 아직 문서에 없다(start~end에는 앞 글자 + 여는 기호 + 글 + 닫는 기호 나머지).
function markRule(re: RegExp, type: MarkType, markLen: number) {
  return new InputRule(re, (state, match, start, end) => {
    const text = match[1]!;
    const s = start + match[0].length - text.length - 2 * markLen;
    return state.tr
      .delete(s + markLen + text.length, end)
      .delete(s, s + markLen)
      .addMark(s, s + text.length, type.create())
      .removeStoredMark(type);
  });
}

function dividerRule() {
  return new InputRule(/^---$/, (state, _m, start) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== N.paragraph) return null;
    const from = $start.before();
    const tr = state.tr.replaceWith(from, $start.after(), [N.divider!.create(), N.paragraph!.create()]);
    return tr.setSelection(TextSelection.create(tr.doc, from + 2));
  });
}

function buildInputRules(calloutIcon: string | null) {
  return inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,3})\s$/, N.heading!, (m) => ({ level: m[1]!.length })),
      textblockTypeInputRule(/^[-*+]\s$/, N.bullet!),
      textblockTypeInputRule(/^\d+[.)]\s$/, N.numbered!),
      textblockTypeInputRule(/^\[(x|X| )?\]\s$/, N.todo!, (m) => ({ checked: m[1]?.toLowerCase() === "x" })),
      textblockTypeInputRule(/^[>"]\s$/, N.quote!),
      textblockTypeInputRule(/^!>\s$/, N.callout!, { icon: calloutIcon }),
      dividerRule(),
      markRule(/(?:^|[^*])\*\*([^*]+)\*\*$/, M.bold!, 2),
      markRule(/(?:^|[^*])\*([^*\s][^*]*)\*$/, M.italic!, 1),
      markRule(/(?:^|[^`])`([^`]+)`$/, M.code!, 1),
    ],
  });
}

// --- 보존 블록 ---

// Notion에서만 고칠 수 있는 블록. 읽기 화면과 같은 렌더러로 그리고, 편집기는 안쪽 이벤트·DOM 변화를 무시한다.
class KeptView implements NodeView {
  dom: HTMLElement;
  private root;
  constructor(node: Node) {
    this.dom = document.createElement("div");
    this.dom.className = "wp-kept";
    this.dom.contentEditable = "false";
    const label = String(node.attrs.label).replace(/^\[\[보존 \d+ · /, "").replace(/]]$/, "");
    this.dom.title = `${label} — Notion에서만 고칠 수 있어요`;
    this.root = createRoot(this.dom);
    const blocks = node.attrs.blocks as WhitepaperBlock[];
    this.root.render(
      <>
        <span className="wp-kept-badge">
          <Lock size={12} aria-hidden /> Notion에서 수정
        </span>
        {blocks.length ? <NotionBlocks blocks={blocks} /> : <p className="notion-muted">{label}</p>}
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

// 보존 블록을 지우거나 고치거나 옮기는 변경, 맨 위 보존 블록 앞에 쓰는 변경은 받지 않는다(서버도 거절한다).
function keptGuard(doc: Node, onBlocked: () => void) {
  const labels = keptLabels(doc);
  const pinnedFirst = doc.firstChild?.type === N.kept ? doc.firstChild : null;
  return new Plugin({
    filterTransaction(tr) {
      if (!tr.docChanged) return true;
      const ok = keptLabels(tr.doc) === labels && (!pinnedFirst || tr.doc.firstChild === pinnedFirst);
      if (!ok) onBlocked();
      return ok;
    },
  });
}

function placeholders() {
  return new Plugin({
    props: {
      decorations(state) {
        const { $from, empty } = state.selection;
        const p = $from.parent;
        if (!empty || !p.isTextblock || p.content.size || p.type === N.table_cell) return null;
        const text = p.type === N.heading ? HEADING_PLACEHOLDER[p.attrs.level as number] : PLACEHOLDER[p.type.name];
        if (!text) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node($from.before(), $from.after(), { class: "wp-placeholder", "data-placeholder": text }),
        ]);
      },
    },
  });
}

// --- "/" 블록 메뉴 ---

type SlashItem = { label: string; hint?: string; words: string; type?: NodeType; attrs?: Record<string, unknown>; insert?: "divider" | "table" };
const SLASH_ITEMS: SlashItem[] = [
  { label: "텍스트", words: "text paragraph 문단 본문 글", type: N.paragraph },
  { label: "제목 1", hint: "#", words: "h1 heading 제목1 큰제목", type: N.heading, attrs: { level: 1 } },
  { label: "제목 2", hint: "##", words: "h2 heading 제목2 소제목", type: N.heading, attrs: { level: 2 } },
  { label: "제목 3", hint: "###", words: "h3 heading 제목3", type: N.heading, attrs: { level: 3 } },
  { label: "글머리 목록", hint: "-", words: "bullet list ul 목록 글머리", type: N.bullet },
  { label: "번호 목록", hint: "1.", words: "numbered list ol 번호 목록", type: N.numbered },
  { label: "할 일", hint: "[]", words: "todo checkbox 할일 체크", type: N.todo },
  { label: "인용", hint: "\"", words: "quote 인용 따옴표", type: N.quote },
  { label: "콜아웃", hint: "!>", words: "callout 콜아웃 강조 안내", type: N.callout },
  { label: "구분선", hint: "---", words: "divider hr 구분선 선", insert: "divider" },
  { label: "표", words: "table 표 테이블", insert: "table" },
];

type Slash = { from: number; to: number; query: string };

function slashAt(state: EditorState): Slash | null {
  const { $cursor } = state.selection as TextSelection;
  if (!$cursor || !$cursor.parent.isTextblock || $cursor.parent.type === N.table_cell) return null;
  const before = $cursor.parent.textBetween(0, $cursor.parentOffset, undefined, "￼");
  const m = /(?:^|\s)\/([^\s/]{0,12})$/.exec(before);
  if (!m) return null;
  return { from: $cursor.pos - m[1]!.length - 1, to: $cursor.pos, query: m[1]! };
}

function matchSlash(query: string): SlashItem[] {
  const q = query.toLowerCase();
  return SLASH_ITEMS.filter((it) => !q || it.label.replace(/\s/g, "").includes(q) || it.label.includes(q) || it.words.includes(q));
}

function applySlash(view: EditorView, slash: Slash, item: SlashItem, calloutIcon: string | null) {
  let tr = view.state.tr.delete(slash.from, slash.to);
  const $pos = tr.selection.$from;
  if (item.type) {
    const attrs = item.type === N.callout ? { icon: calloutIcon } : item.attrs;
    tr = tr.setBlockType($pos.pos, $pos.pos, item.type, attrs);
  } else {
    const node =
      item.insert === "divider"
        ? N.divider!.create()
        : N.table!.create({ header: true }, [0, 1].map(() => N.table_row!.create(null, [0, 1, 2].map(() => N.table_cell!.create()))));
    const empty = $pos.parent.content.size === 0;
    const from = empty ? $pos.before() : $pos.after();
    tr = tr.replaceWith(from, empty ? $pos.after() : from, [node, N.paragraph!.create()]);
    // 표면 첫 칸, 구분선이면 아래 새 줄로
    tr = tr.setSelection(TextSelection.create(tr.doc, item.insert === "table" ? from + 3 : from + node.nodeSize + 1));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// --- 화면 ---

const isMarkActive = (state: EditorState, type: MarkType) => {
  const { from, to, empty, $from } = state.selection;
  return empty ? !!type.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, type);
};

export default function WhitepaperEditor({
  notionPageId,
  userId,
  notionUrl,
  readView,
  onClose,
}: {
  notionPageId: string;
  userId: string;
  notionUrl?: string;
  /** 불러오는 동안 보여 줄 읽기 화면 */
  readView: ReactNode;
  onClose: (saved: boolean) => void;
}) {
  const { message } = AntApp.useApp();
  const [body, setBody] = useState<WhitepaperBody>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [, setTick] = useState(0);
  const mount = useRef<HTMLElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView>();
  const initialDoc = useRef<Node>();
  const slashIndex = useRef(0);
  const slashDismissed = useRef<number | null>(null);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const calloutIcon = useRef<string | null>(null);
  const saveRef = useRef<() => void>(() => {});

  useEffect(() => {
    let alive = true;
    getWhitepaperBody(notionPageId)
      .then((b) => alive && setBody(b))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "백서를 불러오지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [notionPageId]);

  useLayoutEffect(() => {
    if (!body || !mount.current) return;
    const doc = toDoc(body.units);
    initialDoc.current = doc;
    calloutIcon.current = (body.units.find((u) => "type" in u && u.type === "callout") as WhitepaperBlock | undefined)?.icon ?? null;
    let warned = 0;
    const onBlocked = () => {
      if (Date.now() - warned < 3000) return;
      warned = Date.now();
      void message.warning("잠금 표시된 블록은 여기서 지우거나 옮길 수 없어요. Notion에서 고쳐 주세요.");
    };
    const slashKeys = (view: EditorView, e: KeyboardEvent) => {
      if (e.isComposing || view.composing || e.keyCode === 229) return false;
      const slash = slashAt(view.state);
      if (!slash || slashDismissed.current === slash.from) return false;
      const items = matchSlash(slash.query);
      if (!items.length) return false;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        slashIndex.current = (slashIndex.current + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        setTick((n) => n + 1);
        return true;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        applySlash(view, slash, items[Math.min(slashIndex.current, items.length - 1)]!, calloutIcon.current);
        return true;
      }
      if (e.key === "Escape") {
        slashDismissed.current = slash.from;
        setTick((n) => n + 1);
        return true;
      }
      return false;
    };
    const view = new EditorView(
      { mount: mount.current },
      {
        state: EditorState.create({
          doc,
          plugins: [
            history(),
            buildInputRules(calloutIcon.current),
            keymap({
              Enter: chainCommands(moveCell("down"), exitEmptyBlock, splitLikeNotion),
              "Shift-Enter": hardBreak,
              Backspace: chainCommands(undoInputRule, deleteEmptyRowOrTable, resetToParagraph),
              Tab: moveCell("next"),
              "Shift-Tab": moveCell("prev"),
              "Mod-b": toggleMark(M.bold!),
              "Mod-i": toggleMark(M.italic!),
              "Mod-e": toggleMark(M.code!),
              "Mod-z": undo,
              "Mod-Shift-z": redo,
              "Mod-y": redo,
              "Mod-s": () => {
                saveRef.current();
                return true;
              },
            }),
            keymap(baseKeymap),
            gapCursor(),
            placeholders(),
            keptGuard(doc, onBlocked),
          ],
        }),
        nodeViews: { kept: (node) => new KeptView(node) },
        attributes: { class: "project-body notion-body section-gap wp-surface", spellcheck: "false" },
        handleKeyDown: slashKeys,
        handleDOMEvents: {
          // 할 일 체크 상자 누르기
          mousedown(view, e) {
            const target = e.target as HTMLElement;
            if (!target.matches?.("input.wp-check")) return false;
            e.preventDefault();
            const $pos = view.state.doc.resolve(view.posAtDOM(target.nextElementSibling!, 0));
            const todo = $pos.parent;
            if (todo.type === N.todo) view.dispatch(view.state.tr.setNodeMarkup($pos.before(), undefined, { checked: !todo.attrs.checked }));
            return true;
          },
        },
        dispatchTransaction(tr) {
          view.updateState(view.state.apply(tr));
          const slash = slashAt(view.state);
          if (!slash || slash.from !== slashDismissed.current) slashDismissed.current = null;
          if (tr.docChanged) slashIndex.current = 0;
          setTick((n) => n + 1);
        },
      },
    );
    viewRef.current = view;
    view.focus();
    setTick((n) => n + 1);
    return () => {
      view.destroy();
      viewRef.current = undefined;
    };
  }, [body, message]);

  const view = viewRef.current;
  const dirty = !!view && !!initialDoc.current && !view.state.doc.eq(initialDoc.current);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    const v = viewRef.current;
    if (!v || !body || saving) return;
    if (!dirty) return onClose(false);
    setSaving(true);
    try {
      await saveWhitepaperBody(notionPageId, userId, body.source, fromDoc(v.state.doc));
      void message.success("저장했어요. Notion 백서에도 반영됐습니다.");
      onClose(true);
    } catch (e) {
      void message.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
      setSaving(false);
    }
  }
  saveRef.current = () => void save();

  function cancel() {
    if (!dirty) return onClose(false);
    Modal.confirm({
      title: "고친 내용을 버릴까요?",
      content: "저장하지 않은 변경은 사라집니다.",
      okText: "버리기",
      okButtonProps: { danger: true },
      cancelText: "계속 편집",
      onOk: () => onClose(false),
    });
  }

  // 떠 있는 메뉴 위치(편집기 상자 기준)
  const box = wrap.current?.getBoundingClientRect();
  const at = (pos: number) => {
    const c = view!.coordsAtPos(pos);
    return { left: c.left - (box?.left ?? 0), top: c.bottom - (box?.top ?? 0) + 6, above: c.top - (box?.top ?? 0) - 6 };
  };

  const slash = view && view.hasFocus() ? slashAt(view.state) : null;
  const slashItems = slash && slash.from !== slashDismissed.current ? matchSlash(slash.query) : [];
  const sel = view?.state.selection;
  const showBubble = !!view && !!sel && !sel.empty && sel instanceof TextSelection && (view.hasFocus() || linkDraft !== null);

  function applyLink() {
    const v = viewRef.current!;
    const href = (linkDraft ?? "").trim();
    if (href && !SAFE_HREF.test(href)) {
      void message.error("http:// 또는 https://로 시작하고 괄호·공백이 없는 주소만 링크로 걸 수 있어요.");
      return;
    }
    const { from, to } = v.state.selection;
    const tr = v.state.tr.removeMark(from, to, M.link!);
    v.dispatch(href ? tr.addMark(from, to, M.link!.create({ href })) : tr);
    setLinkDraft(null);
    v.focus();
  }

  const mark = (type: MarkType, Icon: typeof Bold, label: string, keys: string) => (
    <button
      type="button"
      className={`wp-bubble-btn${view && isMarkActive(view.state, type) ? " is-active" : ""}`}
      aria-label={label}
      title={`${label} (${keys})`}
      onMouseDown={(e) => {
        e.preventDefault();
        toggleMark(type)(view!.state, view!.dispatch);
      }}
    >
      <Icon size={15} />
    </button>
  );

  return (
    <div className="wp-editor" ref={wrap}>
      <div className="wp-bar" role="toolbar" aria-label="백서 편집">
        <span className="wp-bar-status">
          <span className="wp-bar-dot" aria-hidden />
          {body ? "편집 중" : "불러오는 중…"}
          <span className="wp-bar-hint">
            <kbd>/</kbd> 블록 메뉴 · 고친 블록만 Notion에 저장돼요
          </span>
        </span>
        <span className="wp-bar-actions">
          <Button size="small" onClick={cancel} disabled={saving}>
            취소
          </Button>
          <Button size="small" type="primary" onClick={() => void save()} loading={saving} disabled={!body}>
            저장
          </Button>
        </span>
      </div>
      {error && <Alert type="error" showIcon message={error} className="section-gap" />}
      {!body && !error && <div className="wp-loading">{readView}</div>}
      {body && body.units.some((u) => "kept" in u) && (
        <p className="wp-note">
          <Lock size={12} aria-hidden /> 잠금 표시된 블록(이미지·토글·열 등)은{" "}
          {notionUrl ? (
            <a href={notionUrl} target="_blank" rel="noreferrer">
              Notion 원본
            </a>
          ) : (
            "Notion 원본"
          )}
          에서 고쳐 주세요. 바뀐 블록에 달린 Notion 댓글은 사라집니다.
        </p>
      )}
      {body && <article ref={mount} />}

      {view && slash && slashItems.length > 0 && (
        <div className="wp-pop wp-slash" role="listbox" aria-label="블록 종류" style={{ left: at(slash.from).left, top: at(slash.from).top }}>
          {slashItems.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="option"
              aria-selected={i === Math.min(slashIndex.current, slashItems.length - 1)}
              className="wp-slash-item"
              onMouseDown={(e) => {
                e.preventDefault();
                applySlash(view, slash, item, calloutIcon.current);
              }}
            >
              <span>{item.label}</span>
              {item.hint && <kbd>{item.hint}</kbd>}
            </button>
          ))}
        </div>
      )}

      {showBubble && sel && (
        <div className="wp-pop wp-bubble" style={{ left: at(sel.from).left, top: at(sel.from).above, transform: "translateY(-100%)" }}>
          {linkDraft === null ? (
            <>
              {mark(M.bold!, Bold, "굵게", "⌘B")}
              {mark(M.italic!, Italic, "기울임", "⌘I")}
              {mark(M.code!, Code, "코드", "⌘E")}
              <button
                type="button"
                className={`wp-bubble-btn${isMarkActive(view.state, M.link!) ? " is-active" : ""}`}
                aria-label="링크"
                title="링크"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const existing = view.state.doc.rangeHasMark(sel.from, sel.to, M.link!);
                  if (existing) view.dispatch(view.state.tr.removeMark(sel.from, sel.to, M.link!));
                  else setLinkDraft("https://");
                }}
              >
                <Link2 size={15} />
              </button>
            </>
          ) : (
            <input
              className="wp-link-input"
              autoFocus
              value={linkDraft}
              aria-label="링크 주소"
              onChange={(e) => setLinkDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyLink();
                }
                if (e.key === "Escape") {
                  setLinkDraft(null);
                  view.focus();
                }
              }}
              onBlur={() => setLinkDraft(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
