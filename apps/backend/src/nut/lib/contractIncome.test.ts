import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  contractNumbers,
  contractQuarter,
  incomeGroupName,
  incomeGroups,
  mergeIncomeLines,
  nextPeriodId,
  periodEndOf,
  receiptPeriod,
  receiptPlan,
  vatForecast,
  type ContractInput,
  type ContractType,
} from "./contracts";

const input = (overrides: Partial<ContractInput>): ContractInput => ({
  type: "regular",
  status: "active",
  supplyAmount: 5_000_000,
  contractDate: null,
  schedule: [],
  payoutMonth: null,
  ...overrides,
});

// 2026-2h(19기) 계약을 입금 반기·수입 줄까지 계산한다(contractBook과 같은 순서).
function row(
  id: string,
  type: ContractType,
  quarter: number,
  supply: number,
  options: { personal?: boolean; early?: boolean; received?: Map<string, number>; receivedOn?: string } = {},
) {
  const received = options.received ?? new Map<string, number>();
  const receipt = receiptPeriod(
    { type, periodId: "2026-2h", receiptPeriodId: options.early ? "2026-2h" : null },
    [...received.keys()],
  );
  const numbers = contractNumbers(
    input({ type, supplyAmount: supply, personal: options.personal, receivedOn: options.receivedOn }),
    DEFAULT_RULES,
    { received: [...received.values()].reduce((a, b) => a + b, 0), paidOut: 0 },
    periodEndOf(receipt.periodId),
  );
  return {
    id,
    name: id,
    group: incomeGroupName(2026, quarter, type),
    receipt,
    plan: receiptPlan(receipt.periodId, received, numbers.toReceive),
    numbers,
  };
}

const book = [
  row("NNT", "regular", 4, 4_800_000, { received: new Map([["2026-2h", 5_280_000]]) }),
  row("사운독", "regular", 4, 5_000_000, { early: true }),
  row("루나르트", "regular", 4, 6_000_000),
  row("모드하우스", "regular", 4, 5_000_000),
  row("볼라", "regular", 4, 5_000_000),
  row("PWC", "side", 4, 9_000_000, { early: true, receivedOn: "2026-12-10" }),
  row("인포시즈", "side", 4, 6_500_000, { early: true }),
  row("세타원", "vacation", 3, 4_000_000, { personal: true }),
  row("워프스페이스", "vacation", 3, 3_200_000, { personal: true }),
  row("트이다", "vacation", 3, 4_000_000, { personal: true }),
  row("그로스해커스", "vacation", 3, 0, { personal: true }),
];

describe("입금 반기", () => {
  it("규칙: 방학은 같은 반기, 정규·사이드는 다음 반기", () => {
    expect(nextPeriodId("2026-2h")).toBe("2027-1h");
    expect(nextPeriodId("2027-1h")).toBe("2027-2h");
    expect(receiptPeriod({ type: "vacation", periodId: "2026-2h", receiptPeriodId: null })).toEqual({ periodId: "2026-2h", source: "rule" });
    expect(receiptPeriod({ type: "regular", periodId: "2026-2h", receiptPeriodId: null })).toEqual({ periodId: "2027-1h", source: "rule" });
    expect(receiptPeriod({ type: "side", periodId: "2026-2h", receiptPeriodId: null }).periodId).toBe("2027-1h");
  });

  it("미리 입금됨(직접 정한 반기)이 규칙을, 이은 입금 거래가 그 둘을 이긴다", () => {
    expect(receiptPeriod({ type: "regular", periodId: "2026-2h", receiptPeriodId: "2026-2h" })).toEqual({ periodId: "2026-2h", source: "override" });
    expect(receiptPeriod({ type: "regular", periodId: "2026-2h", receiptPeriodId: "2026-2h" }, ["2027-1h"])).toEqual({ periodId: "2027-1h", source: "received" });
  });

  it("나눠 받으면 받은 돈은 받은 반기에, 남은 돈은 입금 반기에", () => {
    expect(receiptPlan("2027-1h", new Map([["2026-2h", 1_000_000]]), 4_500_000)).toEqual([
      { periodId: "2026-2h", amount: 1_000_000 },
      { periodId: "2027-1h", amount: 4_500_000 },
    ]);
    // 입금 반기보다 늦게 받기 시작했으면 남은 돈도 마지막 받은 반기로.
    expect(receiptPlan("2026-2h", new Map([["2027-1h", 1_000_000]]), 500_000)).toEqual([{ periodId: "2027-1h", amount: 1_500_000 }]);
  });

  it("분기와 수입 줄 이름은 예전 시트를 따른다", () => {
    expect(incomeGroupName(2026, 4, "regular")).toBe("26-2 정규 프로젝트");
    expect(incomeGroupName(2026, 4, "side")).toBe("26-2 비정규 프로젝트");
    expect(incomeGroupName(2026, 3, "vacation")).toBe("26-S 방학 프로젝트");
    expect(incomeGroupName(2027, 1, "vacation")).toBe("26-W 방학 프로젝트");
    expect(incomeGroupName(2026, 2, "regular")).toBe("26-1 정규 프로젝트");
    expect(contractQuarter("vacation", "2026-2h")).toEqual({ year: 2026, quarter: 3 });
    expect(contractQuarter("side", "2027-1h", { year: 2027, quarter: 1 })).toEqual({ year: 2027, quarter: 1 });
  });
});

describe("부가세 연결", () => {
  it("다음 반기에 받는 정규는 부가세도 다음 기, 미리 받으면 입금일의 기에 잡힌다", () => {
    const rows = book.map((item) => ({ ...item.numbers, name: item.name }));
    const late = vatForecast(rows, "2027-01-01", "2027-06-30");
    expect(late.lines.map((line) => line.name)).toEqual(["루나르트", "모드하우스", "볼라"]);
    expect(late.outputTax).toBe(1_600_000);
    const early = vatForecast(rows, "2026-07-01", "2026-12-31");
    expect(early.lines.find((line) => line.name === "PWC")).toMatchObject({ date: "2026-12-10", vat: 900_000 });
    // NNT·사운독·인포시즈·PWC. 개인 계약(방학)은 부가세가 없다.
    expect(early.outputTax).toBe(480_000 + 500_000 + 650_000 + 900_000);
  });
});

describe("수입 계획의 프로젝트 줄", () => {
  it("반기마다 들어올 계약 합계: 법인은 공급가액 × 1.1, 개인은 학회 몫", () => {
    const now = incomeGroups("2026-2h", book);
    expect(now.get("26-2 정규 프로젝트")?.budget).toBe(5_280_000 + 5_500_000);
    expect(now.get("26-2 비정규 프로젝트")?.budget).toBe(17_050_000);
    // (400 + 320 + 400)만 × 96.7% ÷ 2 — 예산안의 '40만원 × 96.7% × 14명'과 같다.
    expect(now.get("26-S 방학 프로젝트")?.budget).toBe(5_415_200);
    const next = incomeGroups("2027-1h", book);
    expect([...next.keys()]).toEqual(["26-2 정규 프로젝트"]);
    expect(next.get("26-2 정규 프로젝트")?.budget).toBe(17_600_000);
  });

  it("같은 이름의 손으로 적은 줄은 계획 금액을 계약 합계로 바꾸고, 없는 그룹은 새 줄로 붙인다(두 번 세지 않음)", () => {
    const stored = [
      { id: "a", name: "26-1 잔금", budget: 7_000_000, sortOrder: 1 },
      { id: "b", name: "26-S 방학 프로젝트", budget: 5_420_000, sortOrder: 4 },
      { id: "c", name: "26-2 정규 프로젝트", budget: 10_780_000, sortOrder: 9 },
    ];
    const { lines, added } = mergeIncomeLines("2026-2h", stored, incomeGroups("2026-2h", book));
    expect(lines.map((line) => [line.name, line.budget, Boolean(line.contracts)])).toEqual([
      ["26-1 잔금", 7_000_000, false],
      ["26-S 방학 프로젝트", 5_415_200, true],
      ["26-2 정규 프로젝트", 10_780_000, true],
    ]);
    expect(added).toMatchObject([{ id: "auto:2026-2h:26-2 비정규 프로젝트", budget: 17_050_000, sortOrder: 10 }]);
    const total = [...lines, ...added].reduce((sum, line) => sum + line.budget, 0);
    // 반기 계약 전체(≈5,250만 공급가액)가 아니라 이 반기에 들어올 돈만 더한다.
    expect(total).toBe(7_000_000 + 5_415_200 + 10_780_000 + 17_050_000);
  });

  it("취소한 계약은 입금 계획이 없다", () => {
    const cancelled = contractNumbers(input({ status: "cancelled" }), DEFAULT_RULES, { received: 0, paidOut: 0 }, "2027-06-30");
    expect(receiptPlan("2027-1h", new Map(), cancelled.toReceive)).toEqual([]);
  });
});
