import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  member: { id: "member-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] } as Record<string, unknown>,
  prisma: { $queryRaw: vi.fn(), $executeRaw: vi.fn(), pastProject: { findMany: vi.fn() }, member: { findMany: vi.fn() } },
}));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/hr/lib/memberPhotos", () => ({
  memberPeople: async () => new Map([["member-2", { personId: "p-2", photo: "https://x/2.png" }]]),
}));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));

import { GET } from "../../../../app/api/v1/pipeline/route";
import { PATCH } from "../../../../app/api/v1/companies/[companyId]/pipeline-stage/route";

type Board = { stages: { stage: string; count: number; hasMore: boolean; cards: Record<string, unknown>[] }[]; summary: Record<string, number> };
const board = async (query = "") =>
  ((await GET(new NextRequest(`https://api.example.test/api/v1/pipeline?${query}`), { params: {} })) as unknown as { body: { data: Board } }).body.data;
const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, description: null, pipeline_stage: null, pipeline_stage_set_at: null, pipeline_stage_set_by_id: null,
  owner_id: "member-2", outcome: null, sent_at: new Date("2026-09-01T00:00:00Z"), event_at: null, project_created_at: null, ...extra,
});

describe("GET /pipeline", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.pastProject.findMany.mockResolvedValue([]);
    mocks.prisma.member.findMany.mockResolvedValue([{ id: "member-2", displayName: "박지윤" }]);
  });

  it("groups companies into stages, honours a fresh manual move and pages each column", async () => {
    mocks.prisma.$queryRaw.mockResolvedValue([
      row("a", { outcome: "in_discussion" }),
      row("b", { outcome: "rejected" }),
      row("c", { pipeline_stage: "won", pipeline_stage_set_at: new Date("2026-09-05T00:00:00Z"), pipeline_stage_set_by_id: "member-2" }),
      row("d"), row("e"),
    ]);
    const data = await board("limit=1");
    const col = (s: string) => data.stages.find((x) => x.stage === s)!;
    expect(data.stages.map((s) => s.stage)).toEqual(["candidate", "contacted", "discussing", "won", "completed", "closed"]);
    expect(col("discussing").cards[0]).toMatchObject({ id: "a", owner: { name: "박지윤", photo: "https://x/2.png" } });
    expect(col("closed").count).toBe(1);
    expect(col("won").cards[0]).toMatchObject({ id: "c", autoStage: "contacted", override: { setBy: { name: "박지윤" } } });
    expect(col("contacted")).toMatchObject({ count: 2, hasMore: true });
  });

  it("only searches never-contacted companies when a query is given", async () => {
    mocks.prisma.$queryRaw.mockResolvedValue([]);
    await board();
    expect((mocks.prisma.$queryRaw.mock.calls[0]![0] as { sql: string }).sql).toContain("c.pipeline_stage IS NOT NULL");
    await board("query=루프");
    expect((mocks.prisma.$queryRaw.mock.calls[1]![0] as { sql: string }).sql).toContain("c.name ILIKE");
  });

  it("companyId만 주면 그 기업 하나의 단계를 읽는다(기업 상세 서랍)", async () => {
    mocks.prisma.$queryRaw.mockResolvedValue([]);
    await board("companyId=c1&query=무시");
    const q = mocks.prisma.$queryRaw.mock.calls[0]![0] as { sql: string; values: unknown[] };
    expect(q.sql).toContain("c.id = ");
    expect(q.sql).not.toContain("c.name ILIKE");
    expect(q.values).toContain("c1");
  });
});

describe("PATCH /companies/:id/pipeline-stage", () => {
  const patch = (body: unknown) =>
    PATCH(new NextRequest("https://api.example.test/x", { method: "PATCH", body: JSON.stringify(body) }), { params: { companyId: "a" } });
  it("rejects unknown stages and missing companies", async () => {
    await expect(patch({ stage: "nope" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    mocks.prisma.$executeRaw.mockResolvedValue(0);
    await expect(patch({ stage: "won" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    mocks.prisma.$executeRaw.mockResolvedValue(1);
    await expect(patch({ stage: null })).resolves.toMatchObject({ body: { data: { stage: null, setAt: null } } });
  });
});
