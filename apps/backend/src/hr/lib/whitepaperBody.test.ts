import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  member: { id: "x", role: "acting", opsRoles: [] } as Record<string, unknown>,
  viewer: { fullAccess: true, notionPageId: null as string | null },
  page: { id: "np-1", name: "알파 (26.4Q)", pmIds: ["pm-1"], memberIds: ["pm-1", "m-1"], companyIds: [] },
  tree: {} as Record<string, unknown[]>,
  append: vi.fn(),
  update: vi.fn(),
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
  listChildren: async (id: string) => mocks.tree[id] ?? [],
}));
vi.mock("@/hr/lib/notion", () => ({
  callNotionRateLimited: (fn: () => unknown) => fn(),
  getNotionClient: () => ({ blocks: { children: { append: mocks.append }, delete: mocks.del }, request: mocks.update }),
}));

import { planBodyWrite, readBody, revisionOf, toSpans, writeBody, type EditBlock, type EditUnit, type WriteOp } from "./whitepaperBody";
import { GET, PUT } from "../../../app/api/v1/whitepapers/[notionPageId]/body/route";

const rt = (plain_text: string, annotations: Record<string, unknown> = {}, link: string | null = null) => ({
  type: "text", plain_text, href: link, text: { content: plain_text, link: link ? { url: link } : null }, annotations: { color: "default", ...annotations },
});
const block = (id: string, type: string, body: Record<string, unknown> = {}, has_children = false) =>
  ({ id, type, has_children, [type]: body }) as never;
const p = (id: string, text: string, has_children = false) => block(id, "paragraph", { rich_text: [rt(text)], color: "default" }, has_children);

// 페이지 np-1의 블록 트리
function page() {
  mocks.tree = {
    "np-1": [
      p("a", "개요"),
      block("t", "toggle", { rich_text: [rt("접힌 내용")], color: "default" }, true),
      block("img", "image", { type: "file", file: { url: "https://s3/x.png" }, caption: [rt("그림")] }),
      block("l", "bulleted_list_item", { rich_text: [rt("목록")], color: "default" }, true),
      block("k", "child_database", { title: "인사이트" }),
      p("z", "끝"),
    ],
    t: [p("t1", "토글 안 글")],
    l: [block("l1", "bulleted_list_item", { rich_text: [rt("안쪽 목록", { bold: true, italic: true })], color: "default" })],
  };
}
const read = async () => (await readBody("np-1")).units;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const plan = async (edit: (u: EditUnit[]) => EditUnit[] | void) => {
  const cur = await read();
  const next = clone(cur);
  const out = edit(next) ?? next;
  return planBodyWrite("np-1", cur, out, {});
};
const text = (u: EditUnit) => ((u as EditBlock).richText ?? []).map((s) => s.text).join("");
const kinds = (ops: WriteOp[]) => ops.map((o) => `${o.kind}:${o.kind === "append" ? `${o.parent}>${o.after}` : o.id}`);

describe("읽기", () => {
  beforeEach(page);

  it("reads nested blocks and keeps only what cannot be written", async () => {
    const units = await read();
    expect(units.map((u) => ("kept" in u ? `kept:${u.id}` : u.type))).toEqual(["paragraph", "toggle", "image", "bulleted_list_item", "kept:k", "paragraph"]);
    expect((units[1] as EditBlock).children?.map(text)).toEqual(["토글 안 글"]);
    expect((units[3] as EditBlock).children?.[0]).toMatchObject({ id: "l1", richText: [{ text: "안쪽 목록", bold: true, italic: true }] });
    expect(units[2]).toMatchObject({ type: "image", hosted: true, caption: [{ text: "그림" }] });
    expect(units[4]).toMatchObject({ kept: "데이터베이스 · 인사이트", reason: expect.stringContaining("Notion에서만") });
  });

  it("keeps mentions it can write and rejects ones it cannot", () => {
    const user = { type: "mention", plain_text: "@김", mention: { type: "user", user: { object: "user", id: "u1", name: "김" } }, annotations: {} };
    expect(toSpans([user])).toEqual([{ text: "@김", mention: { type: "user", user: { id: "u1" } } }]);
    expect(toSpans([{ type: "mention", plain_text: "x", mention: { type: "link_preview", link_preview: { url: "u" } } }])).toBeNull();
    expect(toSpans([rt("a", { underline: true, color: "red" }), rt("b", { underline: true, color: "red" })])).toEqual([{ text: "ab", underline: true, color: "red" }]);
  });
});

describe("쓰기 계획", () => {
  beforeEach(page);

  it("does nothing when nothing changed", async () => {
    expect(await plan(() => undefined)).toEqual([]);
  });

  it("updates edited blocks in place, including nested ones", async () => {
    const ops = await plan((u) => {
      (u[0] as EditBlock).richText = [{ text: "개요 ", href: null }, { text: "새로", underline: true }];
      ((u[1] as EditBlock).children![0] as EditBlock).richText = [{ text: "토글 안 고친 글" }];
      (u[2] as EditBlock).caption = [{ text: "새 설명" }];
    });
    expect(kinds(ops)).toEqual(["update:a", "update:t1", "update:img"]);
    expect(ops[0]).toMatchObject({ body: { rich_text: [{ text: { content: "개요 " } }, { text: { content: "새로" }, annotations: { underline: true } }] } });
    expect(ops[2]).toEqual({ kind: "update", id: "img", type: "image", body: { caption: [expect.objectContaining({ text: { content: "새 설명", link: null } })] } });
  });

  it("inserts before deleting, and nests children under their parent", async () => {
    const ops = await plan((u) => {
      u.splice(1, 0, { type: "heading_2", richText: [{ text: "새 제목" }] });
      (u[4] as EditBlock).children!.push({ type: "to_do", checked: true, richText: [{ text: "할 일" }], children: [{ type: "paragraph", richText: [{ text: "더 깊이" }] }] });
      u.splice(6, 1); // 끝 문단 지우기
    });
    expect(kinds(ops)).toEqual(["append:np-1>a", "append:l>l1", "delete:z"]);
    expect((ops[1] as Extract<WriteOp, { kind: "append" }>).blocks[0]).toMatchObject({ type: "to_do", to_do: { checked: true }, children: [{ type: "paragraph" }] });
  });

  it("indents by re-creating the block under its new parent", async () => {
    const ops = await plan((u) => {
      const [z] = u.splice(5, 1);
      (u[0] as EditBlock).children = [{ ...(z as EditBlock) }];
    });
    expect(kinds(ops)).toEqual(["append:a>null", "delete:z"]);
  });

  it("moves text around a Notion-hosted image instead of moving the image", async () => {
    // 이미지를 맨 위 문단 앞으로 = 문단을 이미지 뒤로
    const ops = await plan((u) => {
      const [img] = u.splice(2, 1);
      u.splice(0, 0, img!);
    });
    expect(kinds(ops)).toEqual(["append:np-1>img", "delete:a", "delete:t"]);
  });

  it("writes at the very top by re-creating the old first block", async () => {
    const ops = await plan((u) => void u.unshift({ type: "paragraph", richText: [{ text: "맨 위" }] }));
    expect(kinds(ops)).toEqual(["append:np-1>a", "delete:a"]);
    expect((ops[0] as Extract<WriteOp, { kind: "append" }>).blocks.map((b) => (b.paragraph as { rich_text: { text: { content: string } }[] }).rich_text[0]!.text.content)).toEqual(["맨 위", "개요"]);
  });

  it("refuses to delete, move or write above kept blocks", async () => {
    await expect(plan((u) => void u.splice(4, 1))).rejects.toThrow(/잠긴 블록/);
    await expect(plan((u) => void u.splice(0, 0, u.splice(4, 1)[0]!))).rejects.toThrow(/잠긴 블록/);
    mocks.tree["np-1"]!.unshift(block("k0", "embed", { url: "https://x" }));
    await expect(plan((u) => void u.unshift({ type: "paragraph", richText: [] }))).rejects.toThrow(/맨 앞 잠긴 블록/);
    // 보존 블록이 든 블록은 지울 수 없다
    mocks.tree.t = [block("kk", "synced_block", {}, true)];
    await expect(plan((u) => void u.splice(2, 1))).rejects.toThrow(/잠긴 블록/);
  });

  it("edits table rows in place and re-creates a table whose width changed", async () => {
    mocks.tree["np-1"] = [block("tb", "table", { table_width: 2, has_column_header: true, has_row_header: false }, true)];
    mocks.tree.tb = [
      block("r1", "table_row", { cells: [[rt("항목")], [rt("내용")]] }),
      block("r2", "table_row", { cells: [[rt("기간")], []] }),
    ];
    const row = (u: EditUnit[], i: number) => (u[0] as EditBlock).children![i] as EditBlock;
    expect(kinds(await plan((u) => void (row(u, 1).cells![1] = [{ text: "4주" }])))).toEqual(["update:r2"]);
    expect(kinds(await plan((u) => void (u[0] as EditBlock).children!.push({ type: "table_row", cells: [[], []] })))).toEqual(["append:tb>r2"]);
    const wider = await plan((u) => (u[0] as EditBlock).children!.forEach((r) => (r as EditBlock).cells!.push([])));
    expect(kinds(wider)).toEqual(["append:np-1>null", "delete:tb"]);
    expect((wider[0] as Extract<WriteOp, { kind: "append" }>).blocks[0]).toMatchObject({ type: "table", table: { table_width: 3, children: [{}, {}] } });
  });
});

describe("Notion 호출", () => {
  it("appends nested children after creating their parent, then deletes", async () => {
    vi.resetAllMocks();
    let n = 0;
    mocks.append.mockImplementation(async ({ children }: { children: unknown[] }) => ({ results: children.map(() => ({ id: `new-${++n}` })) }));
    await writeBody([
      { kind: "append", parent: "np-1", after: "a", blocks: [{ type: "toggle", toggle: {}, children: [{ type: "paragraph", paragraph: {} }] }] },
      { kind: "delete", id: "z" },
    ]);
    expect(mocks.append.mock.calls.map((c) => [c[0].block_id, c[0].after])).toEqual([["np-1", "a"], ["new-1", undefined]]);
    expect(mocks.append.mock.calls[0]![0].children[0]).not.toHaveProperty("children");
    expect(mocks.del).toHaveBeenCalledWith({ block_id: "z" });
  });
});

describe("설치된 Notion SDK", () => {
  it("sends heading_4 updates instead of silently dropping them", async () => {
    const { Client } = await import("@notionhq/client");
    const sent: { url: string; body: unknown }[] = [];
    const real = new Client({
      auth: "t",
      fetch: (async (url: string, init: { body: string }) => {
        sent.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => "{}" };
      }) as never,
    });
    mocks.update.mockImplementationOnce((args) => real.request(args));
    await writeBody([{ kind: "update", id: "h", type: "heading_4", body: { rich_text: [] } }]);
    expect(sent).toEqual([{ url: "https://api.notion.com/v1/blocks/h", body: { heading_4: { rich_text: [] } } }]);
  });
});

describe("GET·PUT /whitepapers/:id/body", () => {
  const params = { params: { notionPageId: "np-1" } };
  const put = (body: unknown) =>
    PUT(new NextRequest("https://api.example.test/x", { method: "PUT", body: JSON.stringify(body) }), params);
  const get = async () =>
    ((await GET(new NextRequest("https://api.example.test/x"), params)) as unknown as { body: { data: { revision: string; units: EditUnit[] } } }).body.data;

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.member = { id: "x", role: "acting", opsRoles: [] };
    mocks.viewer = { fullAccess: true, notionPageId: "m-1" };
    mocks.tree = { "np-1": [p("a", "옛 글")] };
    mocks.append.mockResolvedValue({ results: [{ id: "new-1" }] });
    mocks.invalidate.mockResolvedValue(undefined);
  });

  it("lets participants read and write, and skips writing when nothing changed", async () => {
    const { revision, units } = await get();
    expect(units).toEqual([{ id: "a", type: "paragraph", richText: [{ text: "옛 글" }] }]);
    expect(revision).toBe(revisionOf(units));
    expect(await put({ base: revision, units })).toMatchObject({ body: { data: { changed: 0 } } });
    expect(mocks.update).not.toHaveBeenCalled();
    await put({ base: revision, units: [{ id: "a", type: "paragraph", richText: [{ text: "새 글" }] }] });
    expect(mocks.update).toHaveBeenCalledWith({ path: "blocks/a", method: "patch", body: { paragraph: expect.objectContaining({ rich_text: [expect.objectContaining({ text: { content: "새 글", link: null } })] }) } });
    expect(mocks.invalidate).toHaveBeenCalledTimes(2);
  });

  it("rejects non-participants, stale bases and malformed blocks", async () => {
    const { revision } = await get();
    await expect(put({ base: revision, units: [{ type: "embed" }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(put({ base: revision, units: [] })).resolves.toBeTruthy(); // 다 지우기는 된다(넣기 없음, 지우기만)
    expect(mocks.del).toHaveBeenCalledWith({ block_id: "a" });
    await expect(put({ base: "다른 것", units: [] })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    mocks.viewer = { fullAccess: true, notionPageId: "other" };
    await expect(put({ base: revision, units: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    mocks.member = { id: "x", role: "alumni", opsRoles: [] };
    mocks.viewer = { fullAccess: false, notionPageId: "m-1" };
    await expect(GET(new NextRequest("https://api.example.test/x"), params)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
