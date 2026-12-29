import { describe, expect, it } from "vitest";
import { EditorState, TextSelection } from "prosemirror-state";
import { indent, moveBlock, outdent } from "@/components/editor/commands";
import { features, fromDoc, makeGuard, toDoc, type EditUnit } from "./whitepaperDoc";

const s = (text: string, extra: Record<string, unknown> = {}) => ({ text, ...extra });

const units: EditUnit[] = [
  { id: "h", type: "heading_1", richText: [s("개요")], color: "blue_background" },
  { id: "th", type: "heading_2", richText: [s("접는 제목")], toggleable: true, children: [{ id: "th1", type: "paragraph", richText: [s("안")] }] },
  {
    id: "p",
    type: "paragraph",
    richText: [
      s("앞 "),
      s("굵고 기울임", { bold: true, italic: true }),
      s(" "),
      s("@김", { mention: { type: "user", user: { id: "u1" } } }),
      s("빨강 밑줄\n둘째 줄", { underline: true, color: "red" }),
      s("링크", { href: "https://a.b/c", bold: true }),
      s("E=mc^2", { equation: "E=mc^2" }),
    ],
  },
  {
    id: "b",
    type: "bulleted_list_item",
    richText: [s("목록")],
    children: [
      { id: "b1", type: "numbered_list_item", richText: [s("하나")], children: [{ id: "b11", type: "to_do", richText: [s("할 일")], checked: true }] },
      { id: "b2", type: "numbered_list_item", richText: [] },
    ],
  },
  { id: "t", type: "toggle", richText: [s("토글")], children: [{ id: "k1", kept: "데이터베이스", reason: "Notion에서만" }, { id: "t2", type: "quote", richText: [s("인용")] }] },
  { id: "c", type: "callout", richText: [s("안내")], icon: { type: "emoji", emoji: "💡" }, children: [{ id: "c1", type: "paragraph", richText: [s("콜아웃 안")] }] },
  { id: "code", type: "code", richText: [s("const a = 1;\nreturn a")], language: "javascript", caption: [] },
  { id: "img", type: "image", url: "https://s3/x.png", hosted: true, caption: [s("설명", { italic: true })] },
  { id: "d", type: "divider" },
  {
    id: "tb",
    type: "table",
    hasColumnHeader: true,
    hasRowHeader: false,
    children: [
      { id: "r1", type: "table_row", cells: [[s("항목")], [s("내용")]] },
      { id: "r2", type: "table_row", cells: [[s("기간")], []] },
    ],
  },
  {
    id: "cl",
    type: "column_list",
    children: [
      { id: "col1", type: "column", children: [{ id: "cp", type: "paragraph", richText: [s("왼쪽")], children: [{ id: "cpp", type: "bulleted_list_item", richText: [s("깊이")] }] }] },
      { id: "col2", type: "column", children: [{ id: "k2", kept: "임베드", reason: "Notion에서만" }] },
    ],
  },
];

describe("whitepaperDoc", () => {
  it("keeps heading 4 toggles editable and unchanged", () => {
    const h4: EditUnit[] = [{ id: "h4", type: "heading_4", richText: [s("To. 나림")], toggleable: true, children: [{ id: "h41", type: "paragraph", richText: [s("편지")] }] }];
    expect(fromDoc(toDoc(h4))).toEqual(h4);
  });
  it("round-trips nested Notion blocks, marks, mentions, tables and columns unchanged", () => {
    expect(fromDoc(toDoc(units))).toEqual(units);
  });

  it("indents, outdents and moves blocks with their children", () => {
    let state = EditorState.create({ doc: toDoc(units) });
    const run = (cmd: typeof indent extends (...a: never[]) => infer C ? C : never) => cmd(state, (tr) => (state = state.apply(tr)));
    const at = (text: string) => {
      let pos = -1;
      state.doc.descendants((n, p) => (pos < 0 && n.isTextblock && n.textContent === text ? ((pos = p + 1), false) : true));
      state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));
    };
    at("인용");
    run(outdent(features)); // 토글 밖으로
    const top = fromDoc(state.doc);
    expect(top.map((u) => ("kept" in u ? u.kept : u.type)).slice(4, 6)).toEqual(["toggle", "quote"]);
    at("인용");
    run(indent(features)); // 다시 토글 안으로
    expect(fromDoc(state.doc)).toEqual(units);
    at("목록");
    run(moveBlock(-1)); // 목록(하위째)을 위로
    expect(fromDoc(state.doc).map((u) => ("kept" in u ? u.kept : u.id))).toEqual(["h", "th", "b", "p", "t", "c", "code", "img", "d", "tb", "cl"]);
    expect((fromDoc(state.doc)[2] as { children?: unknown[] }).children).toHaveLength(2);
  });

  it("guards kept blocks and pinned images", () => {
    const guard = makeGuard(units);
    expect(guard(toDoc(units))).toBeNull();
    const without = (list: EditUnit[], id: string): EditUnit[] =>
      list.filter((u) => u.id !== id).map((u) => ("kept" in u || !u.children ? u : { ...u, children: without(u.children, id) }));
    expect(guard(toDoc(without(units, "k1")))).toMatch(/지울 수 없/);
    expect(guard(toDoc(without(units, "img")))).toBeNull(); // Notion 이미지는 지울 수는 있다
    const moved = [...units];
    moved.splice(7, 1);
    moved.splice(6, 0, units[7]!);
    expect(guard(toDoc(moved))).toBeNull(); // 잠긴 블록끼리의 차례는 그대로라 된다(서버가 코드 블록을 옮긴다)
    moved.splice(6, 1);
    moved.splice(0, 0, units[7]!);
    expect(guard(toDoc(moved))).toMatch(/옮기거나/); // 보존 블록을 품은 토글 앞으로는 안 된다
    const swapped = [...units];
    [swapped[7], swapped[10]] = [swapped[10]!, swapped[7]!];
    expect(guard(toDoc(swapped))).toMatch(/옮기거나/);
  });
});
