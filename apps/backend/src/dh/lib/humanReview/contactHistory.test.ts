import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { Prisma } from "@/generated/prisma";

const mocks = vi.hoisted(() => ({
  member: { id: "member-1", role: "acting", opsRoles: [{ opsRole: "external_member" }] } as Record<string, unknown>,
  prisma: {
    $queryRaw: vi.fn(),
    acquisitionRound: { findFirst: vi.fn() },
    member: { findMany: vi.fn() },
    outreach: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/dh/lib/listup/apiHandler", () => ({
  withListupApiHandler: (handler: (...args: unknown[]) => unknown) =>
    (req: unknown, context: { params: unknown }) => handler(req, { member: mocks.member, params: context.params }),
}));

import { GET } from "../../../../app/api/v1/contact-history/route";

type Result = { body: { data: Record<string, unknown>[]; page: { nextCursor: string | null; hasMore: boolean } } };
const list = async (query: string) =>
  (await GET(new NextRequest(`https://api.example.test/api/v1/contact-history?${query}`), { params: {} })) as unknown as Result;
const sql = () => (mocks.prisma.$queryRaw.mock.calls[0]?.[0] as Prisma.Sql).sql;
const row = (id: string, extra: Record<string, unknown> = {}) => ({
  company_id: id, name: id, description: null, last_sent_at: new Date("2026-01-01T00:00:00Z"),
  prev_outreach_id: null, prev_sent_at: null, prev_quarter_id: null, prev_owner_id: null, prev_outcome: null,
  cur_id: null, project_count: 0, has_won: false, ...extra,
});

describe("GET /contact-history", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.prisma.acquisitionRound.findFirst.mockResolvedValue(null);
    mocks.prisma.member.findMany.mockResolvedValue([]);
    mocks.prisma.outreach.findMany.mockResolvedValue([]);
    mocks.prisma.$queryRaw.mockResolvedValue([]);
  });

  it("keeps excluding collaboration companies by default", async () => {
    await list("");
    expect(sql()).toContain("ls.sent_at IS NOT NULL");
    expect(sql()).toMatch(/NOT EXISTS \(SELECT 1 FROM "dh"\."outreaches" w/);
    expect(sql()).toContain("COALESCE(pc.cnt, 0) = 0");
  });

  it("projects=all also returns won or project-only companies and keeps a usable cursor for them", async () => {
    mocks.prisma.$queryRaw.mockResolvedValue([
      row("a", { project_count: 2, has_won: true }),
      // 발송 없이 프로젝트만 있는 기업: 정렬값은 epoch
      row("b", { last_sent_at: new Date(0), project_count: 1 }),
      row("c"),
    ]);
    const result = await list("projects=all&limit=2");
    expect(sql()).toContain("(ls.sent_at IS NOT NULL OR le.id IS NOT NULL OR EXISTS");
    expect(sql()).not.toContain("COALESCE(pc.cnt, 0) = 0");
    expect(sql()).toContain("LEFT JOIN last_sent ls");
    expect(result.body.data.map((item) => [item.projectCount, item.hasWon])).toEqual([[2, true], [1, false]]);
    expect(result.body.page.hasMore).toBe(true);
    const cursor = JSON.parse(Buffer.from(result.body.page.nextCursor!, "base64url").toString());
    expect(cursor).toMatchObject({ k: "1970-01-01T00:00:00.000Z", id: "b" });
  });

  it("컨택(노션 수주 현황)만 있는 기업도 넣고, 가장 최근 컨택의 단계·우선순위·담당자를 싣는다", async () => {
    mocks.prisma.member.findMany.mockResolvedValue([{ id: "m-2", displayName: "김민수" }]);
    mocks.prisma.$queryRaw.mockResolvedValue([
      row("a", { eng_id: "e1", eng_stage: "discussing", eng_priority: "1", eng_owner_id: "m-2" }),
      row("b"),
    ]);
    const result = await list("projects=all");
    expect(sql()).toContain("LEFT JOIN le ON le.company_id = c.id");
    expect(sql()).toContain("GREATEST(ls.sent_at, le.updated_at)");
    expect(result.body.data.map((item) => item.engagement)).toEqual([
      { id: "e1", stage: "discussing", priority: "1", owner: { id: "m-2", name: "김민수" } },
      null,
    ]);
    // 프로젝트 없음 범위도 컨택만 있는 기업을 넣는다.
    await list("");
    expect((mocks.prisma.$queryRaw.mock.calls[1]?.[0] as Prisma.Sql).sql).toContain("(ls.sent_at IS NOT NULL OR le.id IS NOT NULL)");
  });

  it("rejects an unknown projects value", async () => {
    await expect(list("projects=some")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
