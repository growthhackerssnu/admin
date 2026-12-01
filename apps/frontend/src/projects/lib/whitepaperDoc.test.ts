import { describe, expect, it } from "vitest";
import type { WhitepaperEditUnit } from "../api";
import { fromDoc, keptLabels, schema, toDoc } from "./whitepaperDoc";

const s = (text: string, extra: Record<string, unknown> = {}) => ({ text, href: null, ...extra });

describe("whitepaperDoc", () => {
  it("round-trips every editable block type and kept blocks unchanged", () => {
    const units: WhitepaperEditUnit[] = [
      { type: "heading_1", richText: [s("개요")] },
      { type: "heading_2", richText: [s("배경 ")] },
      { type: "heading_3", richText: [] },
      { type: "paragraph", richText: [s("앞 "), s("굵게\n둘째 줄", { bold: true }), s(" "), s("링크", { href: "https://a.b/c" }), s("x()", { code: true })] },
      { type: "paragraph", richText: [] },
      { kept: "[[보존 1 · 이미지]]", blocks: [{ type: "image", url: "https://x/y.png" }] },
      { type: "bulleted_list_item", richText: [s("  들여 쓴 글")] },
      { type: "numbered_list_item", richText: [s("하나", { italic: true })] },
      { type: "to_do", richText: [s("할 일")], checked: true },
      { type: "to_do", richText: [], checked: false },
      { type: "quote", richText: [s("인용\n")] },
      { type: "callout", richText: [s("안내")], icon: "💡" },
      { type: "divider" },
      { type: "table", hasColumnHeader: true, rows: [[[s("항목")], [s("내용")]], [[s("기간")], [s("a|b\nc"), s("굵", { bold: true })]], [[], []]] },
      { kept: "[[보존 2 · 토글 · 안내]]", blocks: [] },
    ];
    const back = fromDoc(toDoc(units));
    const expected = units.map((u) => ("kept" in u ? { kept: u.kept } : u));
    expect(back).toEqual(expected);
    expect(keptLabels(toDoc(units))).toBe("[[보존 1 · 이미지]]\n[[보존 2 · 토글 · 안내]]");
  });

  it("merges same-style neighbours and keeps one mark per span", () => {
    const doc = toDoc([{ type: "paragraph", richText: [s("a", { bold: true }), s("b", { bold: true }), s("c", { bold: true, italic: true })] }]);
    // 굵게+기울임 조각은 하나만(나중 것) 남는다.
    expect(fromDoc(doc)).toEqual([{ type: "paragraph", richText: [s("ab", { bold: true }), s("c", { italic: true })] }]);
  });

  it("drops the code mark where the server line format cannot hold it", () => {
    const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("a`b", [schema.marks.code!.create()])])]);
    expect(fromDoc(doc)).toEqual([{ type: "paragraph", richText: [s("a`b")] }]);
  });

  it("opens an empty page as one empty paragraph and refuses unknown types", () => {
    expect(fromDoc(toDoc([]))).toEqual([{ type: "paragraph", richText: [] }]);
    expect(() => toDoc([{ type: "toggle", richText: [] }])).toThrow(/toggle/);
  });
});
