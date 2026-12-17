import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, periodPayout, projectContracts, projectLineSpend, UNLINKED_PROJECT, withholdingOf, type ContractNumbers } from "./contracts";

const contract = (name: string, payout: number, id?: string) => ({
  id,
  name,
  numbers: { payout, withholding: withholdingOf(payout, 3.3), installments: [{ date: "2026-12-01", supply: 1, vat: 0 }] },
});

describe("인건비(periodPayout)", () => {
  it("계약은 용역비 그대로, 계약 없는 프로젝트 줄은 공급가액 − 학회 몫", () => {
    // 사이드 650만(학회 25%) → 487.5만. 이전 수동 메모 '인포 650 * 0.75'와 같다.
    const result = periodPayout(
      [contract("인포시즈 (26.4Q-S)", 4_875_000, "c1"), contract("취소", 0)],
      [
        { name: "26-W 방학 프로젝트", budget: 11_000_000 }, // 공급 1000만, 학회 50% → 500만
        { name: "26-2 정규 프로젝트", budget: 11_000_000 }, // 정규는 전부 학회
        { name: "26-2 비정규 프로젝트", budget: 1_000, contracts: [{}] }, // 계약에서 계산한 줄은 위에서 셌다
        { name: "잔금", budget: 5_000_000 },
      ],
      DEFAULT_RULES,
    );
    expect(result.lines).toEqual([
      { name: "인포시즈 (26.4Q-S)", contractId: "c1", payout: 4_875_000, withholding: 160_870 },
      // 계약 없는 줄도 원천세 3.3%: 소득세 150,000 + 지방소득세 15,000.
      { name: "26-W 방학 프로젝트", payout: 5_000_000, withholding: 165_000 },
    ]);
    expect(result.total).toBe(9_875_000);
    expect(result.withholding).toBe(325_870);
  });
  it("예산에 인건비가 있으면 예상 잔액에서 용역비를 두 번 빼지 않는다", () => {
    const row = { toReceive: 0, toPay: 1_500_000, vat: 500_000, payout: 1_000_000, paidOut: 0 } as ContractNumbers;
    expect(projectContracts([row]).toPay).toBe(1_500_000);
    expect(projectContracts([row], { vatInBudget: true }).toPay).toBe(1_000_000);
    expect(projectContracts([row], { vatInBudget: true, payoutInBudget: true }).toPay).toBe(0);
  });
});

describe("projectOnlyName", () => {
  it("예전 '기업 · 프로젝트' 이름에서 기업 이름을 뗀다", async () => {
    const { projectOnlyName } = await import("./contracts");
    expect(projectOnlyName("NNT컨설팅 · NNT (26.4Q)")).toBe("NNT (26.4Q)");
    expect(projectOnlyName("NNT (26.4Q)")).toBe("NNT (26.4Q)");
  });
});

describe("프로젝트별 하위 줄(projectLineSpend)", () => {
  const lines = [
    { name: "인포시즈 (26.4Q-S)", contractId: "c1", budget: 4_714_125 },
    { name: "26-W 방학 프로젝트", budget: 4_835_000 },
  ];
  it("이은 계약, 없으면 내용 속 프로젝트 이름으로 나누고 나머지는 미연결", () => {
    const result = projectLineSpend(lines, [
      { contractId: "c1", detail: "용역비", expense: 650_000 },
      { contractId: null, detail: "인포시즈 용역비 (박지윤, 2)", expense: 528_531 },
      { contractId: null, detail: "계좌 이체", expense: 10_000 },
      { contractId: null, detail: "환불", expense: 0 },
    ]);
    expect(result.map((line) => [line.name, line.spent])).toEqual([
      ["인포시즈 (26.4Q-S)", 1_178_531],
      ["26-W 방학 프로젝트", 0],
      [UNLINKED_PROJECT, 10_000],
    ]);
  });
  it("이름이 두 프로젝트에 다 맞으면 짐작하지 않는다", () => {
    const result = projectLineSpend(
      [{ name: "A", budget: 1 }, { name: "AB", budget: 1 }],
      [{ contractId: null, detail: "AB 용역비", expense: 100 }],
    );
    expect(result.at(-1)).toEqual({ name: UNLINKED_PROJECT, budget: 0, spent: 100 });
  });
});
