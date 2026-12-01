import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  member: { id: "x", role: "acting", opsRoles: [] } as Record<string, unknown>,
  viewer: { fullAccess: true, notionPageId: null as string | null },
  page: { id: "np-1", name: "알파 (26.4Q)", pmIds: ["pm-1"], memberIds: ["pm-1", "m-1"], companyIds: [] },
  blocks: [] as unknown[],
  append: vi.fn(),
  del: vi.fn(),
  invalidate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));
vi.mock("@/hr/lib/projectNotion", () => ({ readProjectPage: async () => mocks.page, notionErrorMessage: () => "노션 오류" }));
vi.mock("@/hr/lib/whitepapers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./whitepapers")>()),
  getViewer: async () => mocks.viewer,
  invalidateWhitepaperDetail: mocks.invalidate,
  invalidateWhitepaperList: mocks.invalidate,
  listChildren: async () => mocks.blocks,
}));
vi.mock("@/hr/lib/notion", () => ({
  callNotionRateLimited: (fn: () => unknown) => fn(),
  getNotionClient: () => ({ blocks: { children: { append: mocks.append }, delete: mocks.del } }),
}));

import {
  blocksToSource, colorsByType, splitUnits, blockToText, textToBlock, parseInline, planBodyWrite, toEditBlock, editBlockToText, unitsToSource,
  type SourceUnit,
} from "./whitepaperBody";
import { GET, PUT } from "../../../app/api/v1/whitepapers/[notionPageId]/body/route";

const rt = (plain_text: string, annotations: Record<string, unknown> = {}, href: string | null = null) => ({
  type: "text", plain_text, href, annotations: { color: "default", ...annotations },
});
const block = (id: string, type: string, body: Record<string, unknown> = {}, has_children = false) =>
  ({ id, type, has_children, [type]: body }) as never;

describe("블록 ↔ 줄", () => {
  it("round-trips text blocks with bold/italic/code/links and escapes markers", () => {
    const samples = [
      block("a", "heading_2", { rich_text: [rt("진행 프로세스")] }),
      block("b", "paragraph", { rich_text: [rt("앞 "), rt("굵게", { bold: true }), rt(" *별* "), rt("x()", { code: true }), rt(" 링크", {}, "https://a.b/c")] }),
      block("c", "bulleted_list_item", { rich_text: [rt("[ ] 체크 아님")] }),
      block("d", "to_do", { rich_text: [rt("할 일")], checked: true }),
      block("e", "paragraph", { rich_text: [rt("# 제목 아님\n둘째 줄 <br>")] }),
      block("f", "numbered_list_item", { rich_text: [rt("기울임", { italic: true })] }),
      block("g", "quote", { rich_text: [] }),
      block("h", "divider"),
      block("i", "paragraph", { rich_text: [] }),
    ];
    for (const b of samples) {
      const line = blockToText(b)!;
      expect(line).not.toBeNull();
      const back = textToBlock(line) as Record<string, { rich_text?: { text: { content: string; link: unknown }; annotations?: object }[] }> & { type: string };
      const src = b as unknown as Record<string, { rich_text?: ReturnType<typeof rt>[] }> & { type: string };
      expect(back.type).toBe(src.type);
      const plain = (back[back.type]!.rich_text ?? []).map((t) => t.text.content).join("");
      expect(plain).toBe((src[src.type]!.rich_text ?? []).map((t) => t.plain_text).join(""));
    }
    expect(blockToText(samples[1]!)).toBe("앞 **굵게** \\*별\\* `x()`[ 링크](https://a.b/c)");
    expect(blockToText(samples[3]!)).toBe("- [x] 할 일");
    expect(blockToText(samples[4]!)).toBe("\\# 제목 아님<br>둘째 줄 \\<br>");
  });

  it("keeps blocks it cannot round-trip", () => {
    expect(blockToText(block("a", "image", { type: "external" }))).toBeNull();
    expect(blockToText(block("a", "toggle", { rich_text: [rt("x")] }))).toBeNull();
    expect(blockToText(block("a", "paragraph", { rich_text: [rt("x")] }, true))).toBeNull();
    expect(blockToText(block("a", "paragraph", { rich_text: [rt("x", { color: "red" })] }))).toBeNull();
    expect(blockToText(block("a", "paragraph", { rich_text: [rt("x", { underline: true })] }))).toBeNull();
    expect(blockToText(block("a", "paragraph", { rich_text: [rt("x", { bold: true, italic: true })] }))).toBeNull();
    expect(blockToText(block("a", "paragraph", { rich_text: [{ type: "mention", plain_text: "@사람" }] }))).toBeNull();
    expect(blockToText(block("a", "heading_1", { rich_text: [rt("x")], is_toggleable: true }))).toBeNull();
    const src = blocksToSource([block("a", "paragraph", { rich_text: [rt("글")] }), block("b", "toggle", { rich_text: [rt("안내 ]] 문구")] }, true)]);
    expect(src.map((l) => l.text)).toEqual(["글", "[[보존 1 · 토글 · 안내 ] ] 문구]]"]);
  });

  it("parses markdown-ish lines into Notion block payloads", () => {
    expect(textToBlock("### 회고")).toEqual({ type: "heading_3", heading_3: { rich_text: [{ type: "text", text: { content: "회고", link: null } }] } });
    expect(textToBlock("- [ ] 할 일")).toMatchObject({ type: "to_do", to_do: { checked: false } });
    expect(textToBlock("12. 열둘")).toMatchObject({ type: "numbered_list_item" });
    expect(textToBlock("---")).toEqual({ type: "divider", divider: {} });
    expect(textToBlock("#해시태그").type).toBe("paragraph");
    expect(parseInline("[글](javascript:x)")).toEqual([{ type: "text", text: { content: "[글](javascript:x)", link: null } }]);
    expect(parseInline("**안 닫힘")[0]!.text.content).toBe("**안 닫힘");
    expect(parseInline("x".repeat(4100)).map((t) => t.text.content.length)).toEqual([2000, 2000, 100]);
  });
});

describe("표·색·콜아웃", () => {
  const row = (id: string, ...cells: string[]) => ({ id, type: "table_row", table_row: { cells: cells.map((c) => [rt(c)]) } }) as never;

  it("turns a table into | rows with a header separator and back", () => {
    const table = block("t", "table", { table_width: 2, has_column_header: true, has_row_header: false }, true);
    const text = blocksToSource([table], { t: [row("r1", "항목", "내용"), row("r2", "기간", "a|b")] })[0]!.text;
    expect(text).toBe("| 항목 | 내용 |\n|---|---|\n| 기간 | a\\|b |");
    expect(splitUnits(`앞\n${text}\n뒤`)).toEqual(["앞", text, "뒤"]);
    const back = textToBlock(text) as unknown as { table: { table_width: number; has_column_header: boolean; children: { table_row: { cells: { text: { content: string } }[][] } }[] } };
    expect(back.table.table_width).toBe(2);
    expect(back.table.has_column_header).toBe(true);
    expect(back.table.children.map((r) => r.table_row.cells.map((c) => c.map((t) => t.text.content).join("")))).toEqual([["항목", "내용"], ["기간", "a|b"]]);
    expect(textToBlock("| 하나 |\n| 둘 | 셋 |")).toMatchObject({ table: { table_width: 2, has_column_header: false } });
  });

  it("keeps the page's per-type color and callout icon, and keeps odd-colored blocks", () => {
    const blocks = [
      block("a", "heading_1", { rich_text: [rt("개요")], color: "blue_background" }),
      block("b", "heading_1", { rich_text: [rt("성과")], color: "blue_background" }),
      block("c", "callout", { rich_text: [rt("안내")], color: "gray_background", icon: { type: "emoji", emoji: "💡" } }),
      block("d", "paragraph", { rich_text: [rt("빨강")], color: "red" }),
      block("e", "paragraph", { rich_text: [rt("보통")], color: "default" }),
    ];
    const colors = colorsByType(blocks);
    expect(blocksToSource(blocks).map((u) => u.text)).toEqual(["# 개요", "# 성과", "!> 안내", "[[보존 1 · 문단 · 빨강]]", "보통"]);
    expect(textToBlock("# 새 제목", colors)).toMatchObject({ heading_1: { color: "blue_background" } });
    expect(textToBlock("!> 새 안내", colors)).toMatchObject({ callout: { color: "gray_background", icon: { type: "emoji", emoji: "💡" } } });
    expect(textToBlock("새 문단", colors)).not.toHaveProperty("paragraph.color");
    expect(textToBlock("\\!> 문단")).toMatchObject({ type: "paragraph" });
  });
});

describe("planBodyWrite", () => {
  const L = (id: string, text: string, kept = false): SourceUnit => ({ id, text, kept });
  const K = "[[보존 1 · 표]]";
  const cur = [L("a", "# 개요"), L("b", "본문"), L("k", K, true), L("c", "회고"), L("d", "끝")];
  const texts = (blocks: { type: string; [k: string]: unknown }[]) =>
    blocks.map((b) => ((b[b.type] as { rich_text?: { text: { content: string } }[] }).rich_text ?? []).map((t) => t.text.content).join(""));

  it("only rewrites the changed middle of each segment", () => {
    const plan = planBodyWrite(cur, ["# 개요", "새 본문", K, "회고", "끝"].join("\n"));
    expect(plan.deletes).toEqual(["b"]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]!.after).toBe("a");
    expect(texts(plan.inserts[0]!.blocks)).toEqual(["새 본문"]);
  });

  it("inserts after the kept block for later segments and does nothing when unchanged", () => {
    expect(planBodyWrite(cur, cur.map((l) => l.text).join("\n"))).toEqual({ inserts: [], deletes: [] });
    const plan = planBodyWrite(cur, ["# 개요", "본문", K, "추가", "회고", "끝"].join("\n"));
    expect(plan).toEqual({ inserts: [{ after: "k", blocks: [expect.objectContaining({ type: "paragraph" })] }], deletes: [] });
  });

  it("inserts at the very top by rewriting the old first block", () => {
    const plan = planBodyWrite(cur, ["맨 위", "# 개요", "본문", K, "회고", "끝"].join("\n"));
    expect(plan.inserts[0]!.after).toBe("a");
    expect(texts(plan.inserts[0]!.blocks)).toEqual(["맨 위", "개요"]);
    expect(plan.deletes).toEqual(["a"]);
  });

  it("rejects removing, editing or reordering kept lines, and writing above a top kept block", () => {
    expect(() => planBodyWrite(cur, ["# 개요", "회고"].join("\n"))).toThrow(/보존/);
    expect(() => planBodyWrite(cur, "[[보존 1 · 표 고침]]")).toThrow(/보존/);
    expect(() => planBodyWrite([L("k", K, true), L("c", "x")], ["위", K, "x"].join("\n"))).toThrow(/맨 위/);
    expect(planBodyWrite([], ["첫 줄"].join("\n")).inserts).toEqual([{ after: null, blocks: [expect.objectContaining({ type: "paragraph" })] }]);
  });
});

describe("GET·PUT /whitepapers/:id/body", () => {
  const params = { params: { notionPageId: "np-1" } };
  const put = (body: unknown) =>
    PUT(new NextRequest("https://api.example.test/x", { method: "PUT", body: JSON.stringify(body) }), params);

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.member = { id: "x", role: "acting", opsRoles: [] };
    mocks.viewer = { fullAccess: true, notionPageId: "m-1" };
    mocks.blocks = [block("a", "paragraph", { rich_text: [rt("옛 글")] })];
    mocks.append.mockResolvedValue({ results: [{ id: "new-1" }] });
    mocks.invalidate.mockResolvedValue(undefined);
  });

  it("lets participants read and write, and clears caches after writing", async () => {
    expect(((await GET(new NextRequest("https://api.example.test/x"), params)) as unknown as { body: { data: unknown } }).body.data).toEqual({
      source: "옛 글",
      units: [{ type: "paragraph", richText: [{ text: "옛 글", href: null }] }],
    });
    await put({ base: "옛 글", units: [{ type: "paragraph", richText: [{ text: "옛 글", href: null }] }] });
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.del).not.toHaveBeenCalled();
    await put({ base: "옛 글", units: [{ type: "paragraph", richText: [{ text: "새 글" }] }] });
    expect(mocks.append).toHaveBeenCalledWith(expect.objectContaining({ block_id: "np-1", after: "a" }));
    expect(mocks.del).toHaveBeenCalledWith({ block_id: "a" });
    expect(mocks.invalidate).toHaveBeenCalledTimes(4); // 저장 두 번
  });

  it("rejects non-participants and alumni, and stale bases", async () => {
    await expect(put({ base: "옛 글", units: [{ type: "image", url: "x" }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(put({ base: "옛 글", units: [{ type: "paragraph", richText: [{ text: "x", bold: true, italic: true }] }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(put({ base: "옛 글", units: [{ kept: "[[보존 1 · 표]]" }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    mocks.viewer = { fullAccess: true, notionPageId: "other" };
    await expect(put({ base: "옛 글", source: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    mocks.member = { id: "x", role: "acting", opsRoles: [{ opsRole: "external_lead" }] };
    await expect(put({ base: "다른 글", source: "x" })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    mocks.member = { id: "x", role: "alumni", opsRoles: [] };
    mocks.viewer = { fullAccess: false, notionPageId: "m-1" };
    await expect(GET(new NextRequest("https://api.example.test/x"), params)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.append).not.toHaveBeenCalled();
  });
});

describe("편집기 블록 모양 ↔ 글", () => {
  const row = (id: string, ...cells: unknown[][]) => ({ id, type: "table_row", table_row: { cells } }) as never;

  it("gives the same line for every editable block after a trip through the editor shape", () => {
    const samples = [
      block("a", "heading_1", { rich_text: [rt("개요")], color: "blue_background" }),
      block("b", "paragraph", { rich_text: [rt("앞 "), rt("굵"), rt("게", {}), rt("굵", { bold: true }), rt("게", { bold: true }), rt(" [x] ", {}), rt("링", {}, "https://a.b"), rt("크", {}, "https://a.b")] }),
      block("c", "to_do", { rich_text: [rt("할 일\n둘째 줄")], checked: true }),
      block("d", "callout", { rich_text: [rt("안내", { code: true })], icon: { type: "emoji", emoji: "💡" }, color: "gray_background" }),
      block("e", "paragraph", { rich_text: [rt("- 목록 아님 | <br> \\")] }),
      block("f", "divider"),
      block("g", "numbered_list_item", { rich_text: [] }),
      block("h", "quote", { rich_text: [rt("인용", { italic: true }), rt("!", { italic: true })] }),
    ];
    const colors = colorsByType(samples);
    for (const b of samples) expect(editBlockToText(toEditBlock(b))).toBe(blockToText(b, colors));
    expect(blockToText(samples[1]!)).toBe("앞 굵게**굵게** \\[x\\] [링크](https://a.b)");
    expect(toEditBlock(samples[3]!)).toEqual({ type: "callout", richText: [{ text: "안내", href: null, code: true }], icon: "💡" });

    const table = block("t", "table", { has_column_header: true, table_width: 2 }, true);
    const rows = [row("r1", [rt("항목")], [rt("내용")]), row("r2", [rt("기간")], [rt("a|b"), rt("c", { bold: true })])];
    expect(editBlockToText(toEditBlock(table, rows))).toBe(blockToText(table, {}, rows));
  });

  it("passes kept lines through and rejects what the line format cannot hold", () => {
    const p = { type: "paragraph", richText: [{ text: "글", href: null }] };
    const t = { type: "table", rows: [[[{ text: "칸", href: null }]]] };
    expect(unitsToSource([p, { kept: "[[보존 1 · 이미지]]" }, t])).toBe("글\n[[보존 1 · 이미지]]\n| 칸 |");
    expect(() => unitsToSource([t, t])).toThrow(/표 두 개/);
    expect(() => unitsToSource([{ type: "paragraph", richText: [{ text: "x", href: "https://a.b", bold: true }] }])).toThrow(/옮길 수 없/);
    expect(() => unitsToSource([{ type: "toggle", richText: [] }])).toThrow(/옮길 수 없/);
  });
});
