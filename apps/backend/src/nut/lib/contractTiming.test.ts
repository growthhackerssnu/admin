import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  nutProjectContract: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  nutLedgerEntry: { findMany: vi.fn() },
  pastProject: { findMany: vi.fn() },
  nutTaxInput: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import {
  contractBook, incomeGroups, moveReceipt, numbersIn, partsIn, periodPayout, periodVat, projectContracts, setPartQuarters, supplyDateFor,
  vatForecast, withholdingForecast,
} from "./contracts";

// 인포시즈(26-4Q 사이드, 공급가 650만): 학회 몫 25%, 용역비 487.5만, 부가세 65만.
const infosys = {
  id: "c1", name: "인포시즈", periodId: "2026-2h", type: "side", status: "active", supplyAmount: 6_500_000n, contractDate: null,
  schedule: [], payoutMonth: null, personal: false, internal: false, memberCount: 5, note: null, pastProjectId: null,
  receiptPeriodId: null as string | null, receiptQuarter: null as string | null, vatQuarter: null as string | null,
  payoutQuarter: null as string | null, withholdingQuarter: null as string | null, receivedOn: null as Date | null,
};
type Entry = { income?: number; expense?: number; date: string; periodId?: string; bucket: string };
async function book(contract: Partial<typeof infosys> = {}, entries: Entry[] = []) {
  db.nutProjectContract.findMany.mockResolvedValue([{ ...infosys, ...contract }]);
  db.nutLedgerEntry.findMany.mockResolvedValue(
    entries.map((e) => ({
      contractId: "c1", income: BigInt(e.income ?? 0), expense: BigInt(e.expense ?? 0), bucket: e.bucket,
      periodId: e.periodId ?? "2026-2h", transactionDate: new Date(`${e.date}T00:00:00Z`),
    })),
  );
  return contractBook();
}
// 반기 예산에 잡히는 금액: 수입 · 부가세 · 인건비(원천세 포함).
const budget = ({ rows, rules }: Awaited<ReturnType<typeof book>>, periodId: string) => {
  const parts = partsIn(rows, periodId);
  return [
    [...incomeGroups(periodId, rows).values()].reduce((sum, group) => sum + group.budget, 0),
    periodVat(parts.vat, []).total,
    periodPayout(parts.payroll, [], rules).total,
  ];
};
const paidPayroll: Entry = { expense: 4_714_124, date: "2026-12-21", bucket: "프로젝트 인건비" };

beforeEach(() => {
  vi.clearAllMocks();
  db.pastProject.findMany.mockResolvedValue([]);
  db.nutTaxInput.findMany.mockResolvedValue([]);
});

describe("대금·부가세·인건비를 따로 미룬다", () => {
  it("아무것도 정하지 않으면 셋 다 입금 반기에 잡힌다", async () => {
    const all = await book();
    expect(budget(all, "2026-2h")).toEqual([0, 0, 0]);
    expect(budget(all, "2027-1h")).toEqual([7_150_000, 650_000, 4_875_000]);
  });

  it("분기를 안 정해도 분기로 보인다: 넘어간 대금은 다음 반기 첫 분기, 같은 반기면 프로젝트 분기", async () => {
    const next = (await book()).rows[0]!;
    expect([next.receipt.quarter, next.vat.quarter, next.payroll.quarter, next.withholding.quarter]).toEqual(Array(4).fill("2027-1q"));
    expect((await book({ receiptPeriodId: "2026-2h" })).rows[0]!.receipt.quarter).toBe("2026-4q");
    expect((await book({ vatQuarter: "2027-3q" })).rows[0]!.vat).toMatchObject({ quarter: "2027-3q", followQuarter: "2027-1q" });
  });

  it("인건비는 이번 분기, 부가세는 다음 해 1분기, 대금은 다음 해 3분기", async () => {
    const all = await book({ receiptPeriodId: "2027-2h", receiptQuarter: "2027-3q", vatQuarter: "2027-1q", payoutQuarter: "2026-4q" });
    expect(budget(all, "2026-2h")).toEqual([0, 0, 4_875_000]);
    expect(budget(all, "2027-1h")).toEqual([0, 650_000, 0]);
    expect(budget(all, "2027-2h")).toEqual([7_150_000, 0, 0]);
    // 원천세 예상은 인건비 분기의 말 달, 부가세 예상은 납부 분기 바로 앞 과세기간(2026년 2기).
    expect(withholdingForecast(all.rows.map((row) => ({ name: row.name, ...row.numbers })), "2026-12").paid).toBe(4_875_000);
    const numbers = all.rows.map((row) => ({ name: row.name, ...row.numbers }));
    expect(vatForecast(numbers, "2026-07-01", "2026-12-31").outputTax).toBe(650_000);
    expect(vatForecast(numbers, "2027-01-01", "2027-12-31").outputTax).toBe(0);
  });

  it("이미 지급한 인건비는 대금을 미뤄도 지급한 분기에 남는다", async () => {
    const all = await book({ receiptPeriodId: "2027-2h", receiptQuarter: "2027-3q" }, [paidPayroll]);
    expect(all.rows[0]!.payroll).toMatchObject({ periodId: "2026-2h", quarter: "2026-4q", source: "paid", settled: true });

    expect(budget(all, "2026-2h")).toEqual([0, 0, 4_875_000]);
    expect(budget(all, "2027-2h")).toEqual([7_150_000, 650_000, 0]);
  });

  // 실제 사례(2026-12-31): 12월에 다 준 인건비가 1Q 예산에 또 생겼다.
  it("다 준 인건비는 분기를 바꿔도 옮겨 가지 않고, 원천세만 1Q로 넘어간다", async () => {
    const all = await book({ receiptPeriodId: "2027-1h", receiptQuarter: "2027-1q", payoutQuarter: "2027-1q", withholdingQuarter: "2027-1q" }, [paidPayroll]);
    expect(all.rows[0]!.payroll).toMatchObject({ quarter: "2026-4q", source: "paid", settled: true });
    const lines = (periodId: string) =>
      periodPayout(partsIn(all.rows, periodId).payroll, [], all.rules).lines.map((line) => [line.payout - line.withholding, line.withholding]);
    expect(lines("2026-2h")).toEqual([[4_714_130, 0]]);
    expect(lines("2027-1h")).toEqual([[0, 160_870]]);
    // 부가세·인건비 줄이 없는 예산에서도 낼 돈이 두 번 잡히지 않는다.
    expect(projectContracts(all.rows.map((row) => numbersIn(row, "2027-1h"))).toPay).toBe(650_000 + 160_870);
    expect(projectContracts(all.rows.map((row) => numbersIn(row, "2026-2h"))).toPay).toBeLessThan(10);
  });

  it("일부만 준 인건비는 남은 돈만 옮긴다(합은 그대로)", async () => {
    const all = await book({ payoutQuarter: "2027-3q" }, [{ ...paidPayroll, expense: 2_000_000 }]);
    expect(all.rows[0]!.payroll).toMatchObject({ source: "set", quarter: "2027-3q", paidQuarter: "2026-4q" });
    expect(all.rows[0]!.payroll.plan).toEqual([{ periodId: "2026-2h", amount: 2_000_000 }, { periodId: "2027-2h", amount: 2_714_130 }]);
  });

  it("지난 반기 예산으로 1월에 준 인건비는 지난 반기에 잡힌다", async () => {
    const all = await book({}, [{ ...paidPayroll, date: "2027-01-05" }]);
    expect(all.rows[0]!.payroll).toMatchObject({ periodId: "2026-2h", quarter: "2026-4q" });
  });

  it("일부만 받았으면 남은 돈만 미루고, 부가세는 두 번 세지 않는다", async () => {
    const all = await book({ receiptPeriodId: "2027-2h", receiptQuarter: "2027-4q" }, [{ income: 2_000_000, date: "2026-12-01", bucket: "26-2 비정규 프로젝트" }]);
    expect(budget(all, "2026-2h")).toEqual([2_000_000, 0, 0]);
    expect(budget(all, "2027-2h")).toEqual([5_150_000, 650_000, 4_875_000]);
  });

  it("예산에 부가세·인건비 줄이 없으면 예상 잔액에서 그 반기에 나갈 것만 뺀다", async () => {
    const all = await book({ receiptPeriodId: "2027-2h", receiptQuarter: "2027-3q", vatQuarter: "2027-1q", payoutQuarter: "2026-4q" });
    const toPay = (periodId: string) => projectContracts(all.rows.map((row) => numbersIn(row, periodId))).toPay;
    expect([toPay("2026-2h"), toPay("2027-1h"), toPay("2027-2h")]).toEqual([4_875_000, 650_000, 0]);
  });

  it("부가세 공급시기: 입금일과 같은 과세기간이면 입금일을 그대로 둔다", () => {
    expect(supplyDateFor("2027-1q", "2026-10-21")).toBeUndefined();
    expect(supplyDateFor("2027-1q", "2027-09-30")).toBe("2026-12-31");
    expect(supplyDateFor(null, "2027-09-30")).toBeUndefined();
  });
});

describe("저장", () => {
  it("분기를 고르면 그 분기의 반기도 함께 적는다", async () => {
    db.nutProjectContract.findUnique.mockResolvedValue(infosys);
    db.nutLedgerEntry.findMany.mockResolvedValue([]);
    await moveReceipt("c1", null, null, "2027-3q");
    expect(db.nutProjectContract.update.mock.calls[0]![0].data).toEqual({ receiptPeriodId: "2027-2h", receiptQuarter: "2027-3q", receivedOn: null });
    await expect(moveReceipt("c1", null, null, "2026-2q")).rejects.toThrow(/앞으로는/);
  });

  it("다 받은 계약은 못 옮기고, 일부 받은 계약은 받은 반기 뒤로만 옮긴다", async () => {
    db.nutProjectContract.findUnique.mockResolvedValue(infosys);
    db.nutLedgerEntry.findMany.mockResolvedValue([{ periodId: "2027-1h", income: 7_150_000n }]);
    await expect(moveReceipt("c1", null, null, "2027-3q")).rejects.toThrow(/이은 입금 거래/);
    db.nutLedgerEntry.findMany.mockResolvedValue([{ periodId: "2027-1h", income: 1_000_000n }]);
    await expect(moveReceipt("c1", null, null, "2026-4q")).rejects.toThrow(/이미 받은 돈/);
    await moveReceipt("c1", null, null, "2027-3q");
    expect(db.nutProjectContract.update).toHaveBeenCalledTimes(1);
  });

  it("부가세·인건비 분기만 바꾸고 나머지는 그대로 둔다", async () => {
    db.nutProjectContract.findUnique.mockResolvedValue(infosys);
    await setPartQuarters("c1", { payoutQuarter: "2026-4q" });
    expect(db.nutProjectContract.update.mock.calls[0]![0].data).toEqual({ vatQuarter: undefined, payoutQuarter: "2026-4q", withholdingQuarter: undefined });
    await expect(setPartQuarters("c1", { vatQuarter: "2026-2q" })).rejects.toThrow(/앞으로는/);
    db.nutProjectContract.findUnique.mockResolvedValue({ ...infosys, personal: true });
    await expect(setPartQuarters("c1", { vatQuarter: "2027-1q" })).rejects.toThrow(/개인 계약/);
  });
});
