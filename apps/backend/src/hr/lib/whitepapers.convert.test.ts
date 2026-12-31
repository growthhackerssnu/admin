import { describe, expect, it, vi } from "vitest";

const tree = vi.hoisted(() => ({}) as Record<string, unknown[]>);
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./notion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./notion")>()),
  callNotionRateLimited: (fn: () => unknown) => fn(),
  getNotionClient: () => ({
    blocks: { children: { list: async ({ block_id }: { block_id: string }) => ({ results: tree[block_id] ?? [], has_more: false }) } },
  }),
}));

import { convertBlock } from "./whitepapers";

const block = (id: string, type: string, text: string, has_children = false) => ({
  id, type, has_children, [type]: { rich_text: text ? [{ plain_text: text }] : [] },
});

describe("백서 블록 변환", () => {
  it("제목 4와 그 안의 글을 살린다", async () => {
    tree.from = [block("to", "heading_4", "To. 호준"), block("p", "paragraph", "수고했어")];
    expect(await convertBlock(block("from", "heading_4", "From. 나림", true), 0)).toMatchObject([
      { type: "heading_4", richText: [{ text: "From. 나림" }], children: [{ type: "heading_4" }, { type: "paragraph" }] },
    ]);
  });
  it("모르는 블록도 글과 하위 블록은 버리지 않는다", async () => {
    tree.x = [block("p", "paragraph", "안쪽 글")];
    expect(await convertBlock(block("x", "new_block", "바깥 글", true), 0)).toMatchObject([
      { type: "paragraph", richText: [{ text: "바깥 글" }], children: [{ richText: [{ text: "안쪽 글" }] }] },
    ]);
    expect(await convertBlock(block("x", "new_wrapper", "", true), 0)).toMatchObject([{ richText: [{ text: "안쪽 글" }] }]);
    expect(await convertBlock(block("t", "table_of_contents", ""), 0)).toBeNull();
  });
});
