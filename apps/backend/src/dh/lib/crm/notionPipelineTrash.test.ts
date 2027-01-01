import { beforeEach, describe, expect, it, vi } from "vitest";

// 세타원 27-1Q: 노션에 같은 행이 둘 생겼다가 하나를 지웠는데 파이프라인 카드는 둘로 남았다.
const notionApi = vi.hoisted(() => ({ pages: { retrieve: vi.fn() } }));
vi.mock("@notionhq/client", () => ({ Client: vi.fn(() => notionApi) }));
vi.mock("@/dh/inngest/client", () => ({ inngest: { send: vi.fn() } }));
vi.mock("@/hr/lib/notion", () => ({ callNotionRateLimited: (fn: () => Promise<unknown>) => fn() }));
vi.mock("@/hr/lib/projectNotion", () => ({ findCompanyPage: vi.fn() }));

import { mergeTrashedDuplicates } from "./notionPipeline";

const signed = new Date("2027-01-02");
const gone = { id: "gone", companyId: "c1", targetQuarterId: "q1", notionPageId: "p-gone", nextAction: null, contractSignedAt: signed, company: { name: "세타원" } };
const keep = { id: "keep", companyId: "c1", targetQuarterId: "q1", notionPageId: "p-live", nextAction: null, contractSignedAt: null as Date | null };
const setup = (keeps: unknown[]) => {
  const db = {
    engagement: { findMany: vi.fn().mockResolvedValueOnce([gone]).mockResolvedValueOnce(keeps), update: vi.fn(), delete: vi.fn() },
    engagementActivity: { updateMany: vi.fn(), deleteMany: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(db)),
  };
  return db;
};

describe("mergeTrashedDuplicates", () => {
  beforeEach(() => {
    process.env.NOTION_DH_PIPELINE_API_KEY = "test";
    notionApi.pages.retrieve.mockReset().mockResolvedValue({ archived: true });
  });

  it("moves the records to the live contact and deletes the trashed one", async () => {
    const db = setup([keep]);
    await expect(mergeTrashedDuplicates(db as never, ["p-live"])).resolves.toEqual(["세타원: gone → keep"]);
    expect(db.engagementActivity.updateMany).toHaveBeenCalledWith({ where: { engagementId: "gone", type: { not: "stage_change" } }, data: { engagementId: "keep" } });
    expect(db.engagement.update).toHaveBeenCalledWith({ where: { id: "keep" }, data: { contractSignedAt: signed } });
    expect(db.engagement.delete).toHaveBeenCalledWith({ where: { id: "gone" } });
  });

  it("keeps the signing date the live contact already has", async () => {
    const db = setup([{ ...keep, contractSignedAt: new Date("2026-12-30") }]);
    await mergeTrashedDuplicates(db as never, ["p-live"]);
    expect(db.engagement.update).toHaveBeenCalledWith({ where: { id: "keep" }, data: {} });
  });

  it.each([
    ["no live counterpart", [], { archived: true }],
    ["two live counterparts", [keep, { ...keep, id: "keep2" }], { archived: true }],
    ["the page is not in the trash", [keep], { archived: false }],
  ])("leaves the contact alone: %s", async (_name, keeps, page) => {
    notionApi.pages.retrieve.mockResolvedValue(page);
    const db = setup(keeps);
    await expect(mergeTrashedDuplicates(db as never, ["p-live"])).resolves.toEqual([]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("does nothing when Notion cannot be read or returned no rows", async () => {
    notionApi.pages.retrieve.mockRejectedValue(new Error("404"));
    const db = setup([keep]);
    await expect(mergeTrashedDuplicates(db as never, ["p-live"])).resolves.toEqual([]);
    await expect(mergeTrashedDuplicates(db as never, [])).resolves.toEqual([]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
