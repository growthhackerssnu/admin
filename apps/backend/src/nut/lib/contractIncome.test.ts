import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  addPlaceholders,
  pickPlaceholder,
  placeholderLines,
  contractNumbers,
  contractQuarter,
  incomeGroupName,
  incomeGroups,
  groupQuarter,
  mergeIncomeLines,
  nextPeriodId,
  periodVat,
  projectContracts,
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
    plan: receiptPlan(receipt.periodId, received, numbers.receivedWithoutRecord ? numbers.total : numbers.toReceive),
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

// 실제 사례(2026-11): PWC·인포시즈(26-4Q 사이드)를 '이번 반기'에서 '다음 반기'로 옮겼는데 부가세가 그대로였다.
// 세금 탭 예상(vatForecast), 예산의 부가세 줄(periodVat), 수입 계획 줄, 예상 잔액의 계약 부분이 모두 입금 반기를 따라야 한다.
describe("입금 반기를 옮기면 부가세가 따라간다 (PWC·인포시즈)", () => {
  // 프로덕션 2026-2h 모양: NNT·사운독은 이은 입금 거래가 있고, 나머지는 거래 없음.
  const book2h = (pwcInfo: "2026-2h" | null) => [
    row("NNT", "regular", 4, 4_800_000, { received: new Map([["2026-2h", 5_280_000]]) }),
    row("사운독", "regular", 4, 5_000_000, { received: new Map([["2026-2h", 5_500_000]]) }),
    row("루나르트", "regular", 4, 6_000_000),
    row("모드하우스", "regular", 4, 5_000_000),
    row("볼라", "regular", 4, 5_000_000),
    row("PWC", "side", 4, 9_000_000, { early: pwcInfo === "2026-2h" }),
    row("인포시즈", "side", 4, 6_500_000, { early: pwcInfo === "2026-2h" }),
    row("세타원", "vacation", 3, 4_000_000, { personal: true, received: new Map([["2026-2h", 1_934_000]]) }),
  ];
  const before = book2h("2026-2h");
  const after = book2h(null);
  const rows = (book: ReturnType<typeof book2h>) => book.map((item) => ({ ...item.numbers, name: item.name }));
  const landing = (book: ReturnType<typeof book2h>, periodId: string) =>
    book.filter((item) => item.plan.some((plan) => plan.periodId === periodId));
  const stored2h = [{ id: "s", name: "26-2 비정규 프로젝트", budget: 17_050_000, sortOrder: 8 }];
  const stored1h = [{ id: "w", name: "26-W 방학 프로젝트", budget: 19_800_000, sortOrder: 3 }];
  const groupsWithContracts = new Set(before.map((item) => item.group));
  const incomeLines = (book: ReturnType<typeof book2h>, periodId: string, stored: typeof stored2h) => {
    const merged = mergeIncomeLines(periodId, stored, incomeGroups(periodId, book), groupsWithContracts);
    return [...merged.lines, ...merged.added];
  };

  it("세금 탭: 2026년 2기 부가세 예상이 90만+65만 줄고 2027년 1기가 그만큼 는다", () => {
    const vat2 = (book: ReturnType<typeof book2h>) => vatForecast(rows(book), "2026-07-01", "2026-12-31").outputTax;
    const vat1 = (book: ReturnType<typeof book2h>) => vatForecast(rows(book), "2027-01-01", "2027-06-30").outputTax;
    expect(vat2(before)).toBe(480_000 + 500_000 + 900_000 + 650_000);
    expect(vat2(before) - vat2(after)).toBe(900_000 + 650_000);
    expect(vat1(after) - vat1(before)).toBe(900_000 + 650_000);
    expect(vatForecast(rows(after), "2027-01-01", "2027-06-30").lines.find((line) => line.name === "PWC")?.date).toBe("2027-06-30");
  });

  it("예산의 부가세 줄: 2026-2h는 NNT·사운독만, 2027-1h는 넘어온 계약 + 계약 없는 겨울 방학 예상(1/11)", () => {
    const vat2h = (book: ReturnType<typeof book2h>) => periodVat(landing(book, "2026-2h"), incomeLines(book, "2026-2h", stored2h));
    const vat1h = (book: ReturnType<typeof book2h>) => periodVat(landing(book, "2027-1h"), incomeLines(book, "2027-1h", stored1h));
    // 사용자가 손으로 적었던 값: 2026-2h 'NNT 48 + 사운독 50 + 인포 65 + PWC 90', 2027-1h '26-2 160만원 + 27-W 180만원'.
    expect(vat2h(before).total).toBe(2_530_000);
    expect(vat1h(before).total).toBe(3_400_000);
    expect(vat2h(after).total).toBe(980_000);
    expect(vat1h(after).total).toBe(3_400_000 + 1_550_000);
    expect(vat1h(after).lines.map((line) => line.name)).toEqual(["루나르트", "모드하우스", "볼라", "PWC", "인포시즈", "26-W 방학 프로젝트"]);
  });

  it("수입 계획: 계약이 모두 다음 반기로 간 그룹의 예전 손 금액(1,705만)이 되살아나지 않는다", () => {
    const line = (book: ReturnType<typeof book2h>) => incomeLines(book, "2026-2h", stored2h).find((item) => item.name === "26-2 비정규 프로젝트")!;
    expect(line(before).budget).toBe(17_050_000);
    expect(line(after)).toMatchObject({ budget: 0, contracts: [] });
    // 계약이 아직 없는 그룹은 손으로 적은 대로 둔다.
    expect(incomeLines(after, "2027-1h", stored1h).find((item) => item.name === "26-W 방학 프로젝트")).toMatchObject({ budget: 19_800_000, contracts: undefined });
  });

  it("예상 잔액: 부가세 줄이 있으면 계약 쪽에서는 부가세를 빼지 않는다(두 번 빼지 않음)", () => {
    const numbers = landing(after, "2027-1h").map((item) => item.numbers);
    expect(projectContracts(numbers)).toMatchObject({ vat: 1_600_000 + 1_550_000, payout: 6_750_000 + 4_875_000 });
    expect(projectContracts(numbers, { vatInBudget: true })).toMatchObject({ vat: 0, vatInBudget: true, toPay: 6_750_000 + 4_875_000 });
  });

  it("수입 줄 이름에서 분기를 읽는다(법인화 전 분기는 부가세가 없다)", () => {
    expect(groupQuarter("26-W 방학 프로젝트")).toEqual({ year: 2027, quarter: 1 });
    expect(groupQuarter("26-2 비정규 프로젝트")).toEqual({ year: 2026, quarter: 4 });
    expect(groupQuarter("26-1 잔금")).toBeNull();
    expect(periodVat([], [{ name: "26-1 정규 프로젝트", budget: 19_340_000 }]).total).toBe(0);
  });
});

describe("더미 프로젝트", () => {
  it("그룹 금액 = 계약 합계 + 더미 합계, 계약 없는 그룹도 생긴다", () => {
    const groups = new Map([["26-2 정규 프로젝트", { budget: 5_500_000, contracts: [{ id: "c1", name: "A", amount: 5_500_000 }] }]]);
    addPlaceholders(groups, [
      { groupName: "26-2 정규 프로젝트", amount: 1_100_000 },
      { groupName: "26-W 방학 프로젝트", amount: 6_600_000 },
      { groupName: "26-W 방학 프로젝트", amount: 6_600_000 },
    ]);
    expect(groups.get("26-2 정규 프로젝트")?.budget).toBe(6_600_000);
    expect(groups.get("26-W 방학 프로젝트")).toEqual({ budget: 13_200_000, contracts: [] });
    expect(placeholderLines([
      { groupName: "26-W 방학 프로젝트", amount: 6_600_000 },
      { groupName: "26-W 방학 프로젝트", amount: 6_600_000 },
    ])).toEqual([{ name: "26-W 방학 프로젝트", budget: 13_200_000 }]);
  });
});

describe("실제 금액을 적으면 지울 더미", () => {
  it("입금액이 가장 가까운 더미를 고른다", () => {
    const list = [{ id: "a", name: "미정 프로젝트", amount: 6_600_000n }, { id: "b", name: "미정 프로젝트 2", amount: 5_500_000n }];
    expect(pickPlaceholder(list, 5_500_000, [])?.id).toBe("b");
    expect(pickPlaceholder([], 1, [])).toBeUndefined();
    // 이름이 같은 더미가 먼저: 인포시즈가 680만 원이어도 금액이 더 가까운 포인트쓰리를 지우지 않는다.
    const winter = [
      { id: "point3", name: "포인트쓰리 (더미)", amount: 6_600_000n },
      { id: "infocz", name: "인포시즈", amount: 7_150_000n },
    ];
    expect(pickPlaceholder(winter, 6_800_000, ["인포시즈 (27.1Q)"])?.id).toBe("infocz");
    expect(pickPlaceholder(winter, 7_150_000, ["챗봇 고도화", "포인트쓰리"])?.id).toBe("point3");
    // 다른 기업 이름이 적힌 더미는 새 회사의 금액을 적어도 남는다.
    expect(pickPlaceholder(winter, 6_800_000, ["새 회사"])).toBeUndefined();
  });
});
