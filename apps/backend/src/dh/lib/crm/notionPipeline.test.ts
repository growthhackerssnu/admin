import { describe, expect, it, vi } from "vitest";

vi.mock("@/dh/inngest/client", () => ({ inngest: { send: vi.fn() } }));
vi.mock("@/hr/lib/notion", () => ({ callNotionRateLimited: vi.fn() }));
vi.mock("@/hr/lib/projectNotion", () => ({ findCompanyPage: vi.fn() }));

import { planRow, type SyncContext } from "./notionPipeline";
import { parseRow } from "./notionPipelineMap";

const page = (researchers: { id: string; name: string }[]) => ({
  id: "p1", created_time: "2026-11-01T00:00:00Z", last_edited_time: "2026-11-29T00:00:00Z",
  properties: {
    Name: { type: "title", title: [{ plain_text: "포인트쓰리" }] },
    "성사 여부": { type: "status", status: { name: "미팅 예정" } },
    "사전조사 담당자": { type: "people", people: researchers.map((r) => ({ ...r, person: { email: null } })) },
  },
});
const linked = (extra: Record<string, unknown>) => ({
  id: "e1", ownerId: "lead", researcherId: null, stage: "discussing", stageSetAt: new Date("2026-11-20"), outreach: null,
  targetQuarter: null, projectKinds: [], priority: null, notes: null, latestStatus: null, counterpartContact: null,
  activities: [], updatedAt: new Date("2026-11-20"), startedAt: new Date("2026-11-01"), company: { id: "c1", name: "포인트쓰리" },
  notionSyncedValues: null, ...extra,
});
const ctx = (engagement: unknown): SyncContext => ({
  db: { engagement: { findUnique: vi.fn(async () => engagement), findMany: vi.fn(async () => []) } } as never,
  companies: [], members: [{ id: "m-kim", email: "kim@x.com", displayName: "김주형" }], actorId: "lead", now: new Date("2026-11-30"),
  companyPageTitle: async () => null, claimed: new Set(),
});

describe("사전조사 담당자 → researcher_id", () => {
  it("takes the Notion researcher when it changed since the last sync", async () => {
    const plan = await planRow(ctx(linked({})), parseRow(page([{ id: "u1", name: "김주형" }])));
    expect(plan).toMatchObject({ kind: "sync", researcherId: "m-kim", researcherNotionIds: ["u1"] });
  });
  it("leaves an app-side change alone while Notion stays the same", async () => {
    const plan = await planRow(ctx(linked({ researcherId: "m-other", notionSyncedValues: { researchers: ["u1"] } })), parseRow(page([{ id: "u1", name: "김주형" }])));
    expect(plan).toMatchObject({ kind: "sync", researcherId: undefined });
  });
  it("keeps the app value when Notion clears the researcher", async () => {
    const plan = await planRow(ctx(linked({ researcherId: "m-kim", notionSyncedValues: { researchers: ["u1"] } })), parseRow(page([])));
    expect(plan).toMatchObject({ kind: "sync", researcherId: undefined, researcherNotionIds: [] });
  });
});
