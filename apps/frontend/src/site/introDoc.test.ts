import { describe, expect, it } from "vitest";
import { EditorState, TextSelection } from "prosemirror-state";
import { toggleWholeBlockMark } from "../components/editor/commands";
import { fromDoc, schema, toDoc } from "./introDoc";
import { bodyToText, textToBody } from "./publicIntro";
import type { SiteProjectBlock } from "./content";

describe("introDoc", () => {
  it("round-trips the stored intro blocks unchanged, including text that looks like syntax", () => {
    const blocks: SiteProjectBlock[] = [
      { type: "text", text: "문단" },
      { type: "text", text: "굵은 문단", bold: true },
      { type: "text", text: "목록 하나", list: true },
      { type: "text", text: "굵은 목록", bold: true, list: true },
      { type: "text", text: "인용", quote: true },
      { type: "image", url: "https://cdn.example.com/a.png" },
      { type: "mermaid", code: "flowchart LR\n  A[가] --> B[나]\n\n  - 줄\n  https://example.com" },
      { type: "text", text: "```mermaid" },
      { type: "text", text: "- 목록 아닌 글" },
      { type: "text", text: "**별표 그대로**" },
      { type: "text", text: "https://example.com 주소로 시작하는 글" },
    ];
    expect(fromDoc(toDoc(blocks))).toEqual(blocks);
    // 구역 본문 글(section.body)을 거쳐도 같다
    expect(textToBody(bodyToText(fromDoc(toDoc(textToBody(bodyToText(blocks))))))).toEqual(textToBody(bodyToText(blocks)));
  });

  it("strips pasted code fences and drops empty diagrams", () => {
    const doc = toDoc([{ type: "mermaid", code: "```mermaid\nflowchart LR\n  A --> B\n```" }, { type: "mermaid", code: " " }]);
    expect(fromDoc(doc)).toEqual([{ type: "mermaid", code: "flowchart LR\n  A --> B" }]);
  });

  it("drops empty lines and only marks a block bold when all of it is bold", () => {
    const doc = schema.node("doc", null, [
      schema.node("paragraph"),
      schema.node("paragraph", null, [schema.text("반만 ", [schema.marks.bold!.create()]), schema.text("굵게")]),
    ]);
    expect(fromDoc(doc)).toEqual([{ type: "text", text: "반만 굵게" }]);
  });

  it("toggles bold over the whole block (the site can only show whole-line bold)", () => {
    let state = EditorState.create({ doc: toDoc([{ type: "text", text: "한 줄 전체" }]) });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)));
    toggleWholeBlockMark(schema.marks.bold!)(state, (tr) => (state = state.apply(tr)));
    expect(fromDoc(state.doc)).toEqual([{ type: "text", text: "한 줄 전체", bold: true }]);
  });
});
