import { describe, expect, it } from "vitest";
import { businessPayments, DEFAULT_RULES, payrollGroup, payrollGroupsFor, periodPayout, projectContracts, projectLineSpend, UNLINKED_PROJECT, withholdingOf, type ContractNumbers } from "./contracts";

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
      { name: "26-W 방학 프로젝트", group: "1Q 정규 프로젝트 인건비", payout: 5_000_000, withholding: 110_000 },
    ]);
    expect(result.total).toBe(9_875_000);
    expect(result.withholding).toBe(270_870);
  });
  it("예산에 인건비가 있으면 예상 잔액에서 용역비를 두 번 빼지 않는다", () => {
    const row = { toReceive: 0, toPay: 1_500_000, vat: 500_000, payout: 1_000_000, paidOut: 0 } as ContractNumbers;
    expect(projectContracts([row]).toPay).toBe(1_500_000);
    expect(projectContracts([row], { vatInBudget: true }).toPay).toBe(1_000_000);
    expect(projectContracts([row], { vatInBudget: true, payoutInBudget: true }).toPay).toBe(0);
  });
});

describe("companyOnlyName", () => {
  it("예전 '기업 · 프로젝트' 이름에서 기업 이름만 쓴다", async () => {
    const { companyOnlyName } = await import("./contracts");
    expect(companyOnlyName("NNT컨설팅 · NNT (26.4Q)")).toBe("NNT컨설팅");
    expect(companyOnlyName("사운독")).toBe("사운독");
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

describe("원천세 탭 사업소득 지급액(businessPayments)", () => {
  // 사이드 용역비 4,875,000, 원천세 160,870 → 팀원 4명이 1,178,532.5씩 받는다.
  const contracts = [{ id: "c1", name: "인포시즈 (26.4Q-S)", payout: 4_875_000, withholding: 160_870 }];
  it("거래(실수령액)를 세전으로 되돌리고, 받는 사람별로 합친다", () => {
    const months = businessPayments(
      [
        { date: "2026-12-15", contractId: null, detail: "인포시즈 용역비 (가나다, 1)", expense: 850_000 },
        { date: "2026-12-16", contractId: null, detail: "인포시즈 용역비 (가나다, 2)", expense: 328_531 },
        { date: "2026-12-16", contractId: "c1", detail: "용역비 (라마바)", expense: 1_178_531 },
        { date: "2027-01-05", contractId: null, detail: "강의료 (사아자)", expense: 97_800 },
      ],
      contracts,
      DEFAULT_RULES,
    );
    const dec = months.get("2026-12")!;
    expect(dec.people).toBe(2);
    expect(dec.lines).toEqual([
      { name: "가나다", project: "인포시즈 (26.4Q-S)", paid: 1_218_748, tax: 40_210 },
      { name: "라마바", project: "인포시즈 (26.4Q-S)", paid: 1_218_748, tax: 40_210 },
    ]);
    // 프로젝트를 못 찾으면 지급한 달의 원천징수율로 되돌린다: 97,800 ÷ 0.978.
    expect(months.get("2027-01")!.lines).toEqual([{ name: "사아자", project: undefined, paid: 100_000, tax: 2_200 }]);
  });
  it("한 프로젝트 용역비를 다 주면 세전 합계가 용역비와 같다", () => {
    const net = 4_875_000 - 160_870;
    const months = businessPayments([{ date: "2026-12-20", contractId: "c1", detail: "용역비 일괄", expense: net }], contracts, DEFAULT_RULES);
    expect(months.get("2026-12")!.paid).toBe(4_875_000);
  });
});

describe("인건비 묶음(payrollGroup)", () => {
  it("분기와 정규(방학 포함)·비정규로 나눈다", () => {
    expect(payrollGroup("26-S 방학 프로젝트")).toBe("3Q 정규 프로젝트 인건비");
    expect(payrollGroup("26-S 비정규 프로젝트")).toBe("3Q 비정규 프로젝트 인건비");
    expect(payrollGroup("26-2 비정규 프로젝트")).toBe("4Q 비정규 프로젝트 인건비");
    expect(payrollGroup("26-W 방학 프로젝트")).toBe("1Q 정규 프로젝트 인건비");
    expect(payrollGroup("27-1 비정규 프로젝트")).toBe("2Q 비정규 프로젝트 인건비");
    expect(payrollGroup("잔금")).toBeUndefined();
    expect(payrollGroupsFor("2026-2h")).toEqual(["3Q 정규 프로젝트 인건비", "3Q 비정규 프로젝트 인건비", "4Q 비정규 프로젝트 인건비"]);
    expect(payrollGroupsFor("2027-1h")).toEqual(["1Q 정규 프로젝트 인건비", "1Q 비정규 프로젝트 인건비", "2Q 비정규 프로젝트 인건비"]);
  });
});
