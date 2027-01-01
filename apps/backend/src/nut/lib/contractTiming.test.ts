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
  vatForecast, withholdingForecast, withholdingOf,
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
    // 2027년 율(2.2%)로 바꿔도 12월에 준 돈은 3.3% 그대로라 1Q에 잔액이 생기지 않는다(2027-01-02 사례: 53,626원).
    expect(all.rules.withholdingRate).toBe(2.2);
    expect(lines("2026-2h")).toEqual([[4_714_130, 0]]);
    expect(lines("2027-1h")).toEqual([[0, 160_870]]);
    // 부가세·인건비 줄이 없는 예산에서도 낼 돈이 두 번 잡히지 않는다.
    expect(projectContracts(all.rows.map((row) => numbersIn(row, "2027-1h"))).toPay).toBe(650_000 + 160_870);
    expect(projectContracts(all.rows.map((row) => numbersIn(row, "2026-2h"))).toPay).toBeLessThan(10);
  });

  // 12월에 준 200만은 3.3%(세전 2,068,252), 2027년에 줄 나머지 2,806,748은 2.2%.
  it("일부만 준 인건비는 남은 돈만 옮기고, 남은 돈은 줄 때의 율로 센다", async () => {
    const all = await book({ payoutQuarter: "2027-3q" }, [{ ...paidPayroll, expense: 2_000_000 }]);
    expect(all.rows[0]!.payroll).toMatchObject({ source: "set", quarter: "2027-3q", paidQuarter: "2026-4q" });
    expect(all.rows[0]!.payroll.plan).toEqual([{ periodId: "2026-2h", amount: 2_000_000 }, { periodId: "2027-2h", amount: 2_745_020 }]);
  });

  it("지난 반기 예산으로 1월에 준 인건비는 지난 반기에 잡힌다", async () => {
    const all = await book({}, [{ ...paidPayroll, expense: 4_767_750, date: "2027-01-05" }]);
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

describe("방학 정규 인건비는 참여 인원으로 나눈다", () => {
  // 실제 27-1Q: 인포시즈 650만·4명, 포인트쓰리 600만·4명, 세타원 400만·5명. 용역비 합 825만 ÷ 13명.
  const winter = (id: string, supplyAmount: bigint, memberCount: number | null, extra = {}) =>
    ({ ...infosys, id, name: id, type: "vacation", periodId: "2027-1h", supplyAmount, memberCount, ...extra });
  const payouts = async (contracts: unknown[]) => {
    db.nutProjectContract.findMany.mockResolvedValue(contracts);
    db.nutLedgerEntry.findMany.mockResolvedValue([]);
    return (await contractBook()).rows.map((row) => row.numbers.payout);
  };
  const three = [winter("a", 6_500_000n, 4), winter("b", 6_000_000n, 4), winter("c", 4_000_000n, 5)];

  it("합은 그대로 두고 인원 비율로 나눈다. 학회 몫·부가세는 자기 금액 그대로", async () => {
    const result = await payouts(three);
    expect(result).toEqual([2_538_462, 2_538_461, 3_173_077]);
    expect(result.reduce((a, b) => a + b)).toBe(8_250_000);
    const { rows } = await contractBook();
    expect(rows.map((row) => row.numbers.clubShare)).toEqual([3_250_000, 3_000_000, 2_000_000]);
    expect(rows[2]!.numbers.withholding).toBe(withholdingOf(3_173_077, 2.2));
  });
  it("사이드·취소·내부·다른 분기는 섞지 않는다", async () => {
    const others = [
      winter("side", 1_000_000n, 9, { type: "side" }),
      winter("cancelled", 1_000_000n, 9, { status: "cancelled" }),
      winter("internal", 1_000_000n, 9, { internal: true }),
      winter("summer", 1_000_000n, 9, { periodId: "2027-2h" }),
    ];
    expect(await payouts([...three, ...others])).toEqual([2_538_462, 2_538_461, 3_173_077, 750_000, 500_000, 0, 500_000]);
  });
  it("인원을 모르는 프로젝트가 있으면 자기 용역비를 그대로 둔다", async () => {
    expect(await payouts([winter("a", 6_500_000n, 4), winter("b", 6_000_000n, null)])).toEqual([3_250_000, 3_000_000]);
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
