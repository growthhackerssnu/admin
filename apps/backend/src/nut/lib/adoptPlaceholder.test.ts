import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  pastProject: { findUnique: vi.fn() },
  nutProjectContract: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  nutIncomePlaceholder: { findMany: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/hr/lib/whitepapers", () => ({ getAllWhitepapers: async () => [] }));

import { adoptPlaceholder } from "./contracts";

describe("더미 수입 계획을 실제 프로젝트로 옮기기", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(db));
    db.pastProject.findUnique.mockResolvedValue({ id: "p-1", year: 2027, quarter: 1, title: "결제", status: "in_progress", company: { name: "포인트쓰리" } });
    db.nutProjectContract.create.mockImplementation(async ({ data }) => ({ receiptPeriodId: null, ...data }));
    db.nutIncomePlaceholder.findMany.mockResolvedValue([
      { id: "d-1", name: "인포시즈", amount: 7_150_000n },
      { id: "d-2", name: "포인트쓰리 (더미)", amount: 6_600_000n },
    ]);
  });

  it("부가세 포함 입금액을 공급가액으로 옮기고 그 더미만 지운다", async () => {
    expect(await adoptPlaceholder("p-1", { side: false, memberCount: 4 })).toBe(true);
    expect(db.nutIncomePlaceholder.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { periodId: "2027-1h", groupName: "26-W 방학 프로젝트" } }));
    expect(db.nutProjectContract.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ periodId: "2027-1h", supplyAmount: 6_000_000n, type: "vacation", status: "active", memberCount: 4, pastProjectId: "p-1" }),
    });
    expect(db.nutIncomePlaceholder.delete).toHaveBeenCalledTimes(1);
    expect(db.nutIncomePlaceholder.delete).toHaveBeenCalledWith({ where: { id: "d-2" } });
  });

  it("이름이 같은 더미가 없으면 금액을 짐작하지 않는다", async () => {
    db.pastProject.findUnique.mockResolvedValue({ year: 2027, quarter: 1, title: "x", status: null, company: { name: "새 회사" } });
    expect(await adoptPlaceholder("p-1", { side: false, memberCount: null })).toBe(false);
    expect(db.nutProjectContract.create).not.toHaveBeenCalled();
  });
});
