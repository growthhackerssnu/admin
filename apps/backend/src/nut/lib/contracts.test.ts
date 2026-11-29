import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  contractNumbers,
  projectContracts,
  rulesFrom,
  vatForecast,
  withholdingForecast,
  withholdingOf,
  type ContractInput,
} from "./contracts";
import { projectPeriod } from "./financeRepository";

const PERIOD_END = "2026-12-31";
const contract = (overrides: Partial<ContractInput>): ContractInput => ({
  type: "regular",
  status: "signed",
  supplyAmount: 10_000_000,
  contractDate: "2026-09-01",
  schedule: [],
  payoutMonth: null,
  ...overrides,
});
const none = { received: 0, paidOut: 0 };

describe("프로젝트 계약", () => {
  it("정규 프로젝트는 공급가액 전부가 학회 몫이고 용역비·원천세가 없다", () => {
    const n = contractNumbers(contract({}), DEFAULT_RULES, none, PERIOD_END);
    expect(n).toMatchObject({ vat: 1_000_000, total: 11_000_000, clubShare: 10_000_000, payout: 0, withholding: 0 });
    expect(n.toReceive).toBe(11_000_000);
    expect(n.toPay).toBe(1_000_000);
  });

  it("방학은 절반, 사이드는 25%가 학회 몫이고 나머지 용역비에서 3.3%를 뗀다", () => {
    const vacation = contractNumbers(contract({ type: "vacation" }), DEFAULT_RULES, none, PERIOD_END);
    expect(vacation).toMatchObject({ clubShare: 5_000_000, payout: 5_000_000, withholding: 165_000 });
    const side = contractNumbers(contract({ type: "side" }), DEFAULT_RULES, none, PERIOD_END);
    expect(side).toMatchObject({ clubShare: 2_500_000, payout: 7_500_000, withholding: 247_500 });
  });

  it("학회 몫과 원천징수율은 설정으로 바꾼다", () => {
    const rules = rulesFrom(new Map([["rule:share:side", 30], ["rule:withholding-rate", 2.2]]));
    expect(rules.share).toEqual({ regular: 100, vacation: 50, side: 30 });
    const n = contractNumbers(contract({ type: "side" }), rules, none, PERIOD_END);
    expect(n.payout).toBe(7_000_000);
    expect(n.withholding).toBe(withholdingOf(7_000_000, 2.2));
    expect(withholdingOf(7_000_000, 2.2)).toBe(140_000 + 14_000);
  });

  it("선입금을 받으면 남은 돈이 줄고, 계약으로 나간 돈은 낼 돈에서 빠진다", () => {
    const n = contractNumbers(contract({ type: "vacation" }), DEFAULT_RULES, { received: 5_500_000, paidOut: 5_000_000 }, PERIOD_END);
    expect(n.toReceive).toBe(5_500_000);
    // 부가세 100만 + 용역비 500만 − 이미 나간 500만
    expect(n.toPay).toBe(1_000_000);
  });

  it("취소한 계약은 더 받을 돈·낼 돈·청구 일정이 없다", () => {
    const n = contractNumbers(contract({ status: "cancelled" }), DEFAULT_RULES, { received: 1_000_000, paidOut: 0 }, PERIOD_END);
    expect(n).toMatchObject({ toReceive: 0, toPay: 0, installments: [] });
  });

  it("청구 일정이 공급시기라 부가세 과세기간별로 나뉜다. 일정이 없으면 계약일에 전액", () => {
    const rows = [
      { name: "A", ...contractNumbers(contract({ schedule: [{ date: "2026-06-20", supply: 3_000_000 }, { date: "2026-08-10", supply: 7_000_000 }] }), DEFAULT_RULES, none, PERIOD_END) },
      { name: "B", ...contractNumbers(contract({ supplyAmount: 2_000_000 }), DEFAULT_RULES, none, PERIOD_END) },
    ];
    expect(vatForecast(rows, "2026-01-01", "2026-06-30")).toMatchObject({ supply: 3_000_000, outputTax: 300_000 });
    expect(vatForecast(rows, "2026-07-01", "2026-12-31")).toMatchObject({ supply: 9_000_000, outputTax: 900_000 });
  });

  it("원천세 예상은 용역비를 줄 달(없으면 반기 말 달)에 잡힌다", () => {
    const rows = [
      { name: "방학", ...contractNumbers(contract({ type: "vacation", payoutMonth: "2026-09" }), DEFAULT_RULES, none, PERIOD_END) },
      { name: "사이드", ...contractNumbers(contract({ type: "side" }), DEFAULT_RULES, none, PERIOD_END) },
      { name: "정규", ...contractNumbers(contract({}), DEFAULT_RULES, none, PERIOD_END) },
    ];
    expect(withholdingForecast(rows, "2026-09")).toEqual({
      paid: 5_000_000,
      tax: 165_000,
      names: ["방학"],
      lines: [{ name: "방학", paid: 5_000_000, tax: 165_000 }],
    });
    expect(withholdingForecast(rows, "2026-12")).toEqual({
      paid: 7_500_000,
      tax: 247_500,
      names: ["사이드"],
      lines: [{ name: "사이드", paid: 7_500_000, tax: 247_500 }],
    });
  });

  it("예상 잔액: 들어올 돈은 수입 계획 줄로 세고, 계약에서는 부가세·용역비만 빼서 학회 몫만 남는다", () => {
    const rows = [contractNumbers(contract({ type: "vacation" }), DEFAULT_RULES, none, PERIOD_END)];
    const block = projectContracts(rows);
    expect(block).toMatchObject({ toReceive: 11_000_000, vat: 1_000_000, payout: 5_000_000, toPay: 6_000_000 });
    const incomes = [{ budget: 11_000_000, actual: 0, closed: false }];
    const result = projectPeriod({ currentCash: 1_000_000, lines: [], incomes, contracts: block });
    expect(result.closing).toBe(1_000_000 + 5_000_000);
  });

  it("선입금이 이미 통장에 있어도 학회 몫은 한 번만 센다", () => {
    // 합계 1,100만 중 550만이 들어와 지금 잔액에 있다(수입 줄의 실제 550만).
    const rows = [contractNumbers(contract({ type: "vacation" }), DEFAULT_RULES, { received: 5_500_000, paidOut: 0 }, PERIOD_END)];
    const incomes = [{ budget: 11_000_000, actual: 5_500_000, closed: false }];
    const result = projectPeriod({ currentCash: 5_500_000, lines: [], incomes, contracts: projectContracts(rows) });
    expect(result.closing).toBe(5_000_000);
  });

  it("개인 계약(법인화 전): 부가세·용역비·원천세가 없고 학회는 (금액 − 3.3%)의 절반만 받는다", () => {
    // 인당 80만 × 5명
    const n = contractNumbers(contract({ type: "vacation", personal: true, supplyAmount: 4_000_000 }), DEFAULT_RULES, none, PERIOD_END);
    expect(n).toMatchObject({ personal: true, vat: 0, payout: 0, withholding: 0, clubShare: 1_934_000, total: 1_934_000 });
    expect(n.toReceive).toBe(1_934_000);
    expect(n.toPay).toBe(0);
    const rows = [{ name: "개인", ...n }];
    expect(vatForecast(rows, "2026-01-01", "2026-12-31")).toMatchObject({ supply: 0, outputTax: 0, lines: [] });
    expect(withholdingForecast(rows, "2026-12").paid).toBe(0);
    const incomes = [{ budget: n.total, actual: 0, closed: false }];
    const result = projectPeriod({ currentCash: 0, lines: [], incomes, contracts: projectContracts([n]) });
    expect(result.closing).toBe(1_934_000);
  });
});
