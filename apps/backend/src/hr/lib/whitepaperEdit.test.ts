import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: new Map<string, unknown>(), reads: 0, text: "처음", paths: new Map<string, string>() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    peopleCache: {
      findUnique: async ({ where }: { where: { key: string } }) => m.rows.get(where.key) ?? null,
      upsert: async ({ where, create }: { where: { key: string }; create: unknown }) => void m.rows.set(where.key, JSON.parse(JSON.stringify(create))),
    },
  },
}));
vi.mock("./whitepapers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./whitepapers")>()),
  storedImagePaths: async () => m.paths,
  listChildren: async (id: string) => {
    m.reads++;
    if (id === "toggle") return [{ id: "inner", type: "paragraph", paragraph: { rich_text: [] } }];
    return [
      { id: "p", type: "paragraph", paragraph: { rich_text: [{ type: "text", plain_text: m.text, text: { content: m.text } }] } },
      { id: "toggle", type: "toggle", has_children: true, toggle: { rich_text: [] } },
      { id: "img", type: "image", last_edited_time: "2026-12-30T00:00:00.000Z", image: { type: "file", file: { url: "https://prod-files-secure.s3/x.png?X-Amz-Signature=1" }, caption: [] } },
    ];
  },
}));
vi.mock("./whitepaperImages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./whitepaperImages")>()),
  signWhitepaperImages: async (blocks: { storagePath?: string }[]) => blocks.map((b) => ({ url: `https://signed/${b.storagePath}` })),
}));

import { memoryDelete } from "./memoryCache";
import { openBody } from "./whitepaperEdit";

const page = (lastEditedTime: string | null) => ({ id: "np", lastEditedTime });
const old = "2026-12-30T00:00:00.000Z";

describe("편집 본문 캐시(openBody)", () => {
  beforeEach(() => {
    m.rows.clear();
    m.reads = 0;
    m.paths = new Map([["img-20261230000000000", "np/img.jpg"]]);
    memoryDelete("whitepaper-edit:np");
  });

  it("수정 시각이 같으면 Notion을 다시 읽지 않고, 옮겨 둔 이미지에 서명 URL을 붙인다", async () => {
    const first = await openBody(page(old));
    expect(m.reads).toBe(2);
    memoryDelete("whitepaper-edit:np"); // 다른 서버가 DB에서 읽는 경우
    const again = await openBody(page(old));
    expect(m.reads).toBe(2);
    expect(again.revision).toBe(first.revision);
    expect(again.units.map((u) => (u as { id: string }).id)).toEqual(["p", "toggle", "img"]);
    expect(again.units[2]).toMatchObject({ url: "https://signed/np/img.jpg", hosted: true });
    expect(again.units[2]).not.toHaveProperty("storagePath");
  });

  it("Notion에서 고쳤으면 다시 읽는다", async () => {
    await openBody(page(old));
    await openBody(page("2026-12-30T01:00:00.000Z"));
    expect(m.reads).toBe(4);
  });

  it("방금(같은 분) 고친 글은 저장해 두지 않는다", async () => {
    const now = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    await openBody(page(now));
    expect(m.rows.size).toBe(0);
  });

  it("옮겨 두지 못한 Notion 이미지가 있으면 만료 전까지만 쓴다", async () => {
    m.paths = new Map();
    await openBody(page(old));
    expect((m.rows.get("whitepaper-edit:np") as { data: { expiresAt: number | null } }).data.expiresAt).toBeGreaterThan(Date.now());
  });
});
