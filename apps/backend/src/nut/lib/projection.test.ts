import { describe, expect, it } from "vitest";
import {
  carryOverLine,
  checkFormula,
  closedByAncestor,
  FormulaError,
  projectPeriod,
  type ProjectionLine,
} from "./financeRepository";

const line = (overrides: Partial<ProjectionLine>): ProjectionLine => ({
  id: "x",
  budget: 0,
  actual: 0,
  closed: false,
  recurringAmount: null,
  recurringCount: null,
  paidCount: 0,
  ...overrides,
});

describe("예상 잔액", () => {
  it("표시가 없으면 남은 예산을 다 쓴다고 보고, 넘긴 돈은 그대로 둔다", () => {
    const result = projectPeriod({
      currentCash: 1_000_000,
      lines: [line({ id: "a", budget: 300_000, actual: 100_000 }), line({ id: "b", budget: 100_000, actual: 150_000 })],
      incomes: [],
    });
    expect(result.budgetRest).toBe(200_000);
    expect(result.closing).toBe(800_000);
    expect(result.lines.find((item) => item.id === "b")).toMatchObject({ basis: "budget", expected: 150_000, overrun: 50_000 });
    expect(result.overrun).toBe(50_000);
  });

  it("종료한 항목은 남은 예산을 풀고, 넘긴 돈은 확정한다", () => {
    const result = projectPeriod({
      currentCash: 1_000_000,
      lines: [
        line({ id: "summer-tech", budget: 880_000, actual: 600_000, closed: true }),
        line({ id: "event", budget: 100_000, actual: 130_000, closed: true }),
      ],
      incomes: [],
    });
    expect(result.budgetRest).toBe(0);
    expect(result.closing).toBe(1_000_000);
    expect(result.closedSaved).toBe(280_000 - 30_000);
    expect(result.overrun).toBe(30_000);
  });

  it("정기 지출은 회당 금액 × (총 횟수 − 낸 횟수)만큼 더 나간다", () => {
    const result = projectPeriod({
      currentCash: 500_000,
      lines: [line({ id: "gsuite", budget: 142_560, actual: 47_520, recurringAmount: 23_760, recurringCount: 6, paidCount: 2 })],
      incomes: [],
    });
    expect(result.scheduled).toBe(23_760 * 4);
    expect(result.lines[0]).toMatchObject({ basis: "recurring", remainingCount: 4, expected: 142_560, overrun: 0 });
    expect(result.closing).toBe(500_000 - 95_040);
  });

  it("정기 지출이 예산보다 크면 초과 예상이 나온다", () => {
    const result = projectPeriod({
      currentCash: 0,
      lines: [line({ budget: 1_400_000, actual: 600_000, recurringAmount: 300_000, recurringCount: 5, paidCount: 2 })],
      incomes: [],
    });
    expect(result.lines[0]!.overrun).toBe(100_000);
  });

  it("횟수를 다 채웠으면 더 나가지 않고, 종료가 정기 지출보다 먼저다", () => {
    const done = projectPeriod({
      currentCash: 0,
      lines: [line({ budget: 100, actual: 90, recurringAmount: 30, recurringCount: 3, paidCount: 4 })],
      incomes: [],
    });
    expect(done.scheduled).toBe(0);
    const closed = projectPeriod({
      currentCash: 0,
      lines: [line({ budget: 100, actual: 30, recurringAmount: 30, recurringCount: 3, paidCount: 1, closed: true })],
      incomes: [],
    });
    expect(closed.lines[0]).toMatchObject({ basis: "closed", toSpend: 0 });
  });

  it("들어올 수입은 계획에서 받은 돈을 뺀 것, 종료한 수입은 더하지 않는다", () => {
    const result = projectPeriod({
      currentCash: 100,
      lines: [],
      incomes: [
        { budget: 1_000, actual: 400, closed: false },
        { budget: 500, actual: 600, closed: false },
        { budget: 700, actual: 0, closed: true },
      ],
    });
    expect(result.incomeToCome).toBe(600);
    expect(result.closing).toBe(700);
  });
});

describe("다음 반기로 이월", () => {
  const source = { id: "2026-2h", label: "2026-2 · 19기 운영팀 임기" };

  it("복사된 잔금 줄이 있으면 그 줄을 쓴다", () => {
    expect(carryOverLine(["프로젝트 수입", "26-2 잔금"], source, 3_456_789.4)).toEqual({
      name: "26-2 잔금",
      budget: 3_456_789,
      note: "2026-2 · 19기 운영팀 임기 예상 잔액에서 이월(3,456,789원)",
    });
  });

  it("없으면 이전 반기 이름으로 잔금 줄을 만들고, 음수는 0원", () => {
    expect(carryOverLine(["프로젝트 수입"], source, -10)).toMatchObject({ name: "26-2 잔금", budget: 0 });
  });
});

describe("상위 항목 종료", () => {
  const nodes = [
    { id: "major", parentId: null, closed: true },
    { id: "middle", parentId: "major", closed: false },
    { id: "minor", parentId: "middle", closed: false },
    { id: "other", parentId: null, closed: false },
    { id: "other-minor", parentId: "other", closed: true },
  ];

  it("대분류를 종료하면 아래 중분류·소분류가 모두 종료로 잡힌다", () => {
    expect([...closedByAncestor(nodes)].sort()).toEqual(["middle", "minor"]);
  });

  it("자기만 종료한 항목은 상위 종료가 아니고, 상위 표시가 없으면 아무것도 물려받지 않는다", () => {
    const inherited = closedByAncestor(nodes);
    expect(inherited.has("other-minor")).toBe(false);
    expect(inherited.has("major")).toBe(false);
    expect(closedByAncestor(nodes.map((node) => ({ ...node, closed: false }))).size).toBe(0);
  });
});

describe("계산식 확인", () => {
  const values = new Map([
    ["summer-participants", 13],
    ["unit", 20_000],
  ]);

  it("설정에 있는 이름과 함수는 통과한다", () => {
    expect(() => checkFormula("80000 * summer-participants", values)).not.toThrow();
    expect(() => checkFormula("round(unit * 1.5) + max(1, 2)", values)).not.toThrow();
  });

  it("없는 이름은 한글 메시지로 모두 알려준다", () => {
    expect(() => checkFormula("summer-participant * unitt + unitt", values)).toThrow(
      /설정에 없는 이름이 있습니다: summer-participant, unitt\./,
    );
    expect(() => checkFormula("summer-participant", values)).toThrow(FormulaError);
  });

  it("문법 오류도 FormulaError로 돌려준다", () => {
    expect(() => checkFormula("unit * (2 + 3", values)).toThrow(FormulaError);
    expect(() => checkFormula("unit / 0", values)).toThrow(/0으로 나눌 수 없습니다/);
  });
});
