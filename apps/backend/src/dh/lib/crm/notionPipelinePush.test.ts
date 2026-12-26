import { beforeEach, describe, expect, it, vi } from "vitest";

// 운영에서 본 실패: PwC를 27-1Q → 26-4Q로 옮기고 push했는데 노션 쓰기가 403(restricted_resource)으로 실패,
// Inngest 재시도가 앱을 27-1Q로 되돌리고 notion_sync_error까지 지웠다.
const notionApi = vi.hoisted(() => ({
  databases: { retrieve: vi.fn(async () => ({ title: [] })) },
  pages: { retrieve: vi.fn(), update: vi.fn() },
}));
vi.mock("@notionhq/client", () => ({ Client: vi.fn(() => notionApi) }));
vi.mock("@/dh/inngest/client", () => ({ inngest: { send: vi.fn() } }));
vi.mock("@/hr/lib/notion", () => ({ callNotionRateLimited: (fn: () => Promise<unknown>) => fn() }));
vi.mock("@/hr/lib/projectNotion", () => ({ findCompanyPage: vi.fn() }));

import { pushEngagement } from "./notionPipeline";

const PAGE_ID = "40e40bd1-0676-8062-9055-c6e32c457520";
const notionPage = {
  id: PAGE_ID, created_time: "2026-10-01T00:00:00Z", last_edited_time: "2026-11-30T09:00:00Z",
  properties: {
    Name: { type: "title", title: [{ plain_text: "PWC" }] },
    "성사 여부": { type: "status", status: { name: "확정" } },
    "수주 시즌": { type: "multi_select", multi_select: [{ name: "27-1Q" }] },
  },
};
const forbidden = Object.assign(new Error("Insufficient permissions for this endpoint."), { code: "restricted_resource", status: 403 });

let row: Record<string, unknown>;
const db = {
  engagement: {
    findUnique: vi.fn(async () => row),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      if ("targetQuarterId" in data) row.targetQuarter = data.targetQuarterId === "q-27-1" ? { year: 2027, quarter: 1 } : { year: 2026, quarter: 4 };
      Object.assign(row, data);
    }),
  },
  $queryRaw: vi.fn(async () => [{ v: "1" }]),
  company: { findMany: vi.fn(async () => []) },
  member: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => ({ id: "admin" })) },
  targetQuarter: { upsert: vi.fn(async ({ create }: { create: { year: number } }) => ({ id: create.year === 2027 ? "q-27-1" : "q-26-4" })) },
  $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(db)),
};

describe("pushEngagement: 앞 시즌으로 옮긴 뒤 노션 쓰기가 실패할 때", () => {
  beforeEach(() => {
    process.env.NOTION_DH_PIPELINE_API_KEY = "test";
    notionApi.pages.retrieve.mockResolvedValue(notionPage);
    notionApi.pages.update.mockRejectedValue(forbidden);
    row = {
      id: "cmx20nnwj000ln70uoyhshp2k", notionPageId: PAGE_ID, source: "other", ownerId: "admin", researcherId: null,
      stage: "won", stageSetAt: new Date("2026-11-01"), outreach: null, targetQuarter: { year: 2026, quarter: 4 },
      projectKinds: [], priority: null, notes: null, latestStatus: null, counterpartContact: null, activities: [],
      updatedAt: new Date("2026-12-01T02:12:58Z"), startedAt: new Date("2026-10-01"), companyId: "c1",
      company: { id: "c1", name: "PWC" },
      notionSyncedValues: { stage: "won", priority: null, quarter: "27-1Q", meetingAt: null, projectKinds: [], notes: null, latestStatus: null, phone: null, linkedin: null },
      notionSyncError: null,
    };
  });

  it("keeps 26-4Q across retries and leaves the sync error", async () => {
    // 첫 실행 + Inngest 재시도 두 번.
    for (let i = 0; i < 3; i++) await expect(pushEngagement(db as never, row.id as string)).rejects.toThrow("Insufficient permissions");
    expect(notionApi.pages.update).toHaveBeenCalledTimes(3);
    expect(notionApi.pages.update.mock.calls.at(-1)?.[0]).toMatchObject({ properties: { "수주 시즌": { multi_select: [{ name: "26-4Q" }] } } });
    expect(row.targetQuarter).toEqual({ year: 2026, quarter: 4 });
    expect((row.notionSyncedValues as { quarter: string }).quarter).toBe("27-1Q"); // 아직 노션에 못 썼다
    expect(row.notionSyncError).toBeTruthy();
  });

  it("records 26-4Q as synced once the Notion write succeeds", async () => {
    notionApi.pages.update.mockResolvedValue({});
    await expect(pushEngagement(db as never, row.id as string)).resolves.toBe("synced");
    expect(row.targetQuarter).toEqual({ year: 2026, quarter: 4 });
    expect((row.notionSyncedValues as { quarter: string }).quarter).toBe("26-4Q");
    expect(row.notionSyncError).toBeNull();
  });
});
