import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  store: {} as Record<string, Record<string, unknown>>,
  notion: {
    blocks: { children: { list: vi.fn() }, update: vi.fn() },
    databases: { query: vi.fn() },
    pages: { update: vi.fn() },
  },
  insert: vi.fn(),
  icon: vi.fn(),
  claimed: 1,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRaw: async () => m.claimed,
    peopleCache: { findUnique: async () => ({ data: m.store }), deleteMany: async () => ({}) },
    company: { findMany: async () => [] },
  },
}));
vi.mock("./dbCache", () => ({ mergeCacheRecord: async (_: string, rec: object) => void Object.assign(m.store, rec) }));
vi.mock("./notion", async (original) => ({ ...(await original<object>()), getNotionClient: () => m.notion, callNotionRateLimited: (fn: () => unknown) => fn() }));
vi.mock("./notionUpload", () => ({ insertFirstImage: m.insert }));
vi.mock("./profileImage", async (original) => ({ ...(await original<object>()), getStorageAdminClient: () => ({}) }));
vi.mock("./projectIcons", async (original) => ({ ...(await original<object>()), setLogoIcon: m.icon }));
vi.mock("./projectNotion", () => ({ getCompaniesSchema: async () => ({ link: { databaseId: "c" }, titleProperty: "Name" }) }));

import { companyKey, projectCover, syncNotionLogos } from "./notionLogos";

const OURS = "https://x.supabase.co/storage/v1/object/public/hr-profile-photos/whitepapers/";
const old = "2026-01-01T00:00:00.000Z";
const run = (url: string, createdTime = old) =>
  syncNotionLogos({ covers: [], projects: [{ notionPageId: "p1", createdTime }], order: ["p1"], thumbnails: async () => new Map([["p1", url]]) });
const company = (over: object = {}) => ({
  id: "c1",
  created_time: old,
  icon: { type: "emoji", emoji: "💼" },
  properties: {
    Name: { type: "title", title: [{ plain_text: "인포시즈" }] },
    로고: { type: "files", files: [] },
    프로젝트: { type: "relation", relation: [{ id: "p1" }] },
  },
  ...over,
});

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.clearAllMocks();
  m.store = {};
  m.claimed = 1;
  m.insert.mockResolvedValue("b1");
  m.notion.blocks.children.list.mockResolvedValue({ results: [{ type: "heading_1" }] });
  m.notion.blocks.update.mockResolvedValue({});
  m.notion.databases.query.mockResolvedValue({ results: [], has_more: false });
});

describe("syncNotionLogos", () => {
  it("노션 \"썸네일\" 속성을 어드민 썸네일과 맞추고, 사람이 올린 파일은 그대로 둔다", async () => {
    const files = (f: object[]) => ({ 썸네일: { type: "files", files: f } });
    const covers = [
      projectCover("empty", files([])),
      projectCover("stale", files([{ type: "external", external: { url: OURS + "old.jpg" } }])),
      projectCover("same", files([{ type: "external", external: { url: OURS + "same.jpg" } }])),
      projectCover("mine", files([{ type: "file", file: { url: "https://notion/x.png" } }])),
    ].map((c) => c!);
    const thumbnails = new Map(covers.map((c) => [c.notionPageId, `${OURS}${c.notionPageId}.jpg`]));
    await syncNotionLogos({ covers, projects: [], order: [], thumbnails: async () => thumbnails });
    expect(m.notion.pages.update.mock.calls.map(([arg]) => arg.page_id)).toEqual(["empty", "stale"]);
    expect(projectCover("p", {})).toBeNull();
  });

  it("첫 블록이 이미지가 아니면 한 번만 넣고, 로고가 바뀌면 넣은 블록을 바꾼다", async () => {
    await run(OURS + "a.jpg");
    await run(OURS + "a.jpg");
    expect(m.insert).toHaveBeenCalledTimes(1);
    await run(OURS + "b.jpg");
    expect(m.insert).toHaveBeenCalledTimes(1);
    expect(m.notion.blocks.update).toHaveBeenCalledWith({ block_id: "b1", image: { external: { url: OURS + "b.jpg" } } });
  });

  it("사람이 넣은 이미지가 있거나, 막 만든 페이지거나, 다른 인스턴스가 도는 중이면 넣지 않는다", async () => {
    await run(OURS + "a.jpg", new Date().toISOString());
    m.claimed = 0;
    expect(await run(OURS + "a.jpg")).toBeNull();
    m.claimed = 1;
    m.notion.blocks.children.list.mockResolvedValue({ results: [{ type: "image" }] });
    await run(OURS + "a.jpg");
    await run(OURS + "b.jpg");
    expect(m.insert).not.toHaveBeenCalled();
    expect(m.notion.blocks.update).not.toHaveBeenCalled();
  });

  it("기업 페이지에 첫 이미지·로고 속성·아이콘을 채우고, 사람이 올린 로고와 고른 아이콘은 둔다", async () => {
    m.notion.databases.query.mockResolvedValue({ results: [company()], has_more: false });
    await run(OURS + "a.jpg");
    expect(m.insert).toHaveBeenCalledWith("c1", OURS + "a.jpg");
    expect(m.notion.pages.update).toHaveBeenCalledWith({
      page_id: "c1",
      properties: { 로고: { files: [{ type: "external", name: "인포시즈 로고", external: { url: OURS + "a.jpg" } }] } },
    });
    expect(m.icon).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    m.store = {};
    const mine = company({ icon: { type: "emoji", emoji: "🚀" } });
    mine.properties.로고.files = [{ file: { url: "https://notion/mine.png?sig=1" } }] as never;
    m.notion.databases.query.mockResolvedValue({ results: [mine], has_more: false });
    await run(OURS + "a.jpg");
    expect(m.notion.pages.update).not.toHaveBeenCalled();
    expect(m.icon).not.toHaveBeenCalled();
  });

  it("이름의 (WIP)·띄어쓰기는 무시하고 견준다", () => {
    expect(companyKey("S-OIL (WIP)")).toBe("s-oil");
    expect(companyKey("어니스트 플라워")).toBe(companyKey("어니스트플라워"));
  });
});
