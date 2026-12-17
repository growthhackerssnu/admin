import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, periodPayout, projectContracts, type ContractNumbers } from "./contracts";

const contract = (name: string, payout: number) => ({ name, numbers: { payout, installments: [{ date: "2026-12-01", supply: 1, vat: 0 }] } });

describe("인건비(periodPayout)", () => {
  it("계약은 용역비 그대로, 계약 없는 프로젝트 줄은 공급가액 − 학회 몫", () => {
    // 사이드 650만(학회 25%) → 487.5만. 이전 수동 메모 '인포 650 * 0.75'와 같다.
    const result = periodPayout(
      [contract("인포시즈 (26.4Q-S)", 4_875_000), contract("취소", 0)],
      [
        { name: "26-W 방학 프로젝트", budget: 11_000_000 }, // 공급 1000만, 학회 50% → 500만
        { name: "26-2 정규 프로젝트", budget: 11_000_000 }, // 정규는 전부 학회
        { name: "26-2 비정규 프로젝트", budget: 1_000, contracts: [{}] }, // 계약에서 계산한 줄은 위에서 셌다
        { name: "잔금", budget: 5_000_000 },
      ],
      DEFAULT_RULES,
    );
    expect(result.lines).toEqual([
      { name: "인포시즈 (26.4Q-S)", payout: 4_875_000 },
      { name: "26-W 방학 프로젝트", payout: 5_000_000 },
    ]);
    expect(result.total).toBe(9_875_000);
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
