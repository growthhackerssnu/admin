import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ prisma: { pastProject: { findMany: vi.fn() }, $queryRaw: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
import { companyListMeta } from "./recontact";

describe("companyListMeta", () => {
  it("재수주 후보: 마지막 프로젝트가 2–4분기 전이고 이번 분기 발송이 없는 기업만, 산업은 가나다순", async () => {
    const now = new Date("2026-12-01T00:00:00Z"); // 2026년 4분기
    vi.setSystemTime(now);
    mocks.prisma.pastProject.findMany.mockResolvedValue([
      { companyId: "old", status: "completed", year: 2026, quarter: 2 }, // 2분기 전 → 후보
      { companyId: "sent", status: "completed", year: 2026, quarter: 1 }, // 3분기 전이지만 이번 분기 발송 → 아님
      { companyId: "recent", status: "completed", year: 2026, quarter: 4 }, // 이번 분기 → 아님
      { companyId: "active", status: "in_progress", year: 2025, quarter: 4 }, // 진행 중 → 아님
    ]);
    mocks.prisma.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
      strings.join("").includes("industry_category")
        ? [{ industry: "커머스" }, { industry: "금융" }]
        : [{ company_id: "sent", sent_at: new Date("2026-11-20T00:00:00Z") }]);
    const r = await companyListMeta();
    expect(r.recontactIds).toEqual(["old"]);
    expect(r.meta).toEqual({ recontactCount: 1, industries: ["금융", "커머스"] });
    vi.useRealTimers();
  });
});
