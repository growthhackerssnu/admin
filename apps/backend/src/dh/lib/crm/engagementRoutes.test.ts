import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const tx = {
    company: { findUnique: vi.fn(), create: vi.fn() },
    member: { count: vi.fn(), findMany: vi.fn() },
    contact: { count: vi.fn(), create: vi.fn() },
    contactEndpoint: { findFirst: vi.fn(), create: vi.fn() },
    targetQuarter: { findUnique: vi.fn() },
    engagement: { create: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
    engagementActivity: { create: vi.fn() },
  };
  return {
    queueNotionPush: vi.fn(),
    member: { id: "m1", role: "acting", opsRoles: [{ opsRole: "external_member" }] } as Record<string, unknown>,
    tx,
    prisma: { ...tx, $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/dh/lib/crm/notionPipeline", () => ({ queueNotionPush: mocks.queueNotionPush }));
vi.mock("@/dh/lib/idempotency", () => ({
  withIdempotency: (_req: unknown, _m: unknown, _r: unknown, _p: unknown, handler: (tx: unknown) => unknown) => handler(mocks.tx),
}));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));

import { POST } from "../../../../app/api/v1/engagements/route";
import { PATCH } from "../../../../app/api/v1/engagements/[engagementId]/route";

const row = (extra: Record<string, unknown> = {}) => ({
  id: "e1", companyId: "c1", source: "inbound", outreachId: null, ownerId: "m1", coOwnerIds: [], counterpartContactId: null,
  stage: "contacted", stageSetAt: new Date("2026-11-01T00:00:00Z"), stageSetById: "m1", targetQuarterId: null,
  startedAt: new Date("2026-11-01T00:00:00Z"), nextAction: null, nextActionDueDate: null, createdById: "m1",
  createdAt: new Date(), updatedAt: new Date(), outreach: null, counterpartContact: null, targetQuarter: null,
  company: { id: "c1", name: "루프" }, ...extra,
});
const req = (method: string, body: unknown) =>
  new NextRequest("https://api.example.test/x", { method, body: JSON.stringify(body), headers: { "Idempotency-Key": "k" } });

describe("engagement routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tx.member.count.mockResolvedValue(1);
    mocks.tx.member.findMany.mockResolvedValue([{ id: "m1", displayName: "박지윤" }]);
    mocks.tx.contact.count.mockResolvedValue(1);
  });

  it("registers an inbound engagement with a new company, quick-added counterpart and first memo", async () => {
    mocks.tx.company.create.mockResolvedValue({ id: "c1" });
    mocks.tx.contact.create.mockResolvedValue({ id: "ct1" });
    mocks.tx.contactEndpoint.findFirst.mockResolvedValue(null);
    mocks.tx.engagement.create.mockResolvedValue(row({ counterpartContactId: "ct1" }));
    const res = (await POST(req("POST", {
      company: { name: "루프" }, source: "inbound", ownerId: "m1", startedAt: "2026-11-29",
      counterpart: { name: "김대표", email: "CEO@loop.kr", phone: "010" }, memo: "먼저 연락 옴",
    }), { params: {} })) as unknown as { status: number; body: { data: { owner: { name: string } } } };
    expect(res.status).toBe(201);
    expect(res.body.data.owner.name).toBe("박지윤");
    expect(mocks.tx.contactEndpoint.create).toHaveBeenCalledWith({ data: expect.objectContaining({ address: "ceo@loop.kr", contactId: "ct1" }) });
    expect(mocks.tx.engagement.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ source: "inbound", counterpartContactId: "ct1", stage: "contacted", startedAt: new Date("2026-11-29T00:00:00.000Z") }),
    }));
    expect(mocks.tx.engagementActivity.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: "note", body: "먼저 연락 옴" }) });
    expect(mocks.queueNotionPush).toHaveBeenCalledWith("e1");
  });

  it("PATCH priority saves it and queues a Notion push after commit", async () => {
    mocks.tx.engagement.findUnique.mockResolvedValue(row());
    mocks.tx.engagement.findUniqueOrThrow.mockResolvedValue(row({ priority: "2", notionPageId: "abc-def" }));
    const res = (await PATCH(req("PATCH", { priority: "2" }), { params: { engagementId: "e1" } })) as unknown as {
      body: { data: { priority: string; notionUrl: string } };
    };
    expect(mocks.tx.engagement.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { priority: "2" } });
    expect(res.body.data).toMatchObject({ priority: "2", notionUrl: "https://www.notion.so/abcdef" });
    expect(mocks.queueNotionPush).toHaveBeenCalledWith("e1");
    await expect(PATCH(req("PATCH", { priority: "9" }), { params: { engagementId: "e1" } })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("PATCH stage auto-logs a stage change; other fields do not", async () => {
    mocks.tx.engagement.findUnique.mockResolvedValue(row());
    mocks.tx.engagement.findUniqueOrThrow.mockResolvedValue(row({ stage: "won" }));
    await PATCH(req("PATCH", { stage: "won" }), { params: { engagementId: "e1" } });
    expect(mocks.tx.engagementActivity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "stage_change", fromStage: "contacted", toStage: "won", authorId: "m1" }),
    });
    vi.clearAllMocks();
    mocks.tx.member.findMany.mockResolvedValue([]);
    mocks.tx.engagement.findUnique.mockResolvedValue(row());
    mocks.tx.engagement.findUniqueOrThrow.mockResolvedValue(row());
    await PATCH(req("PATCH", { nextAction: "제안서 보내기", nextActionDueDate: "2026-12-03" }), { params: { engagementId: "e1" } });
    expect(mocks.tx.engagementActivity.create).not.toHaveBeenCalled();
    expect(mocks.tx.engagement.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { nextAction: "제안서 보내기", nextActionDueDate: new Date("2026-12-03T00:00:00.000Z") },
    });
  });

  it("refuses to change the source of a bot engagement", async () => {
    mocks.tx.engagement.findUnique.mockResolvedValue(row({ source: "outbound_bot", outreachId: "o1" }));
    await expect(PATCH(req("PATCH", { source: "inbound" }), { params: { engagementId: "e1" } })).rejects.toMatchObject({ code: "STATE_CONFLICT" });
  });
});
