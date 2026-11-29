import { describe, expect, it } from "vitest";
import { budgetSheetRows, budgetWorkbook, formulaText, type BudgetExportInput } from "./budgetExport";
import { readXlsx } from "./pastLedgerImport";

const node = (n: Partial<BudgetExportInput["budgetTree"][number]> & { id: string; name: string }) => ({
  parentId: null,
  level: "minor" as const,
  kind: "expense",
  budget: 0,
  actual: 0,
  order: 0,
  amount: 0,
  billing: "every",
  offSeason: false,
  ...n,
});

const fixture: BudgetExportInput = {
  period: { label: "2026-2 · 19기 운영팀 임기", start: "2026-07-01", end: "2026-12-31", asOf: "2026-11-29", operatingCohort: 19 },
  incomeLines: [
    { name: "회비", budget: 3_000_000, actual: 2_400_000, sortOrder: 0, closed: false },
    { name: "후원금", budget: 1_000_000, actual: 0, sortOrder: 1, closed: true, note: "기업 후원" },
  ],
  parameters: [
    { id: "dues", label: "1인당 식비", value: 30000, unit: "원" },
    { id: "people", label: "인원", value: 20, unit: "명" },
  ],
  derivedParameters: [],
  budgetTree: [
    node({ id: "m1", name: "행사비", level: "major", budget: 900_000, actual: 650_000, order: 0 }),
    node({ id: "md1", name: "MT", level: "middle", parentId: "m1", budget: 900_000, actual: 650_000 }),
    node({ id: "s1", name: "식비", parentId: "md1", budget: 600_000, actual: 500_000, formulaExpression: "dues * people", order: 1 }),
    node({ id: "s2", name: "숙소", parentId: "md1", budget: 300_000, actual: 150_000, order: 0, note: "펜션" }),
    node({ id: "m2", name: "구독료", level: "major", budget: 0, actual: 0, order: 1, billing: "spring", offSeason: true, amount: 120_000 }),
    node({ id: "x", name: "수입 항목", level: "major", kind: "income", budget: 5, order: 2 }),
  ],
  ledger: [
    { date: "2026-07-10", type: "income", bucket: "회비", detail: "7월 회비", income: 2_400_000, expense: 0, balance: 2_400_000 },
    { date: "2026-08-01", type: "expense", bucket: "식비", detail: "MT 장보기", income: 0, expense: 500_000, balance: 1_900_000, claimant: "김지원" },
  ],
};

describe("formulaText", () => {
  it("변수를 값·단위로 바꾸고 연산자를 ×÷로", () => {
    expect(formulaText("dues * people / 2", fixture.parameters)).toBe("30,000원 × 20명 ÷ 2");
  });
});

describe("budgetSheetRows", () => {
  const rows = budgetSheetRows(fixture);
  const at = (r: number) => rows[r - 1]!;

  it("수입 → 지출(대·중·소, 순서대로) → 합계 순서", () => {
    expect(rows.map((r) => r.kind)).toEqual([
      "title", "subtitle", "blank", "header",
      "section", "income", "income", "total", "blank",
      "section", "major", "middle", "minor", "minor", "major", "total", "blank", "total",
    ]);
    expect(at(1).cells[0]).toBe("GH 2026-2 · 19기 운영팀 임기 예산안");
    expect(at(13).cells[2]).toBe("숙소"); // order 0이 먼저
    expect(at(14).cells.slice(2, 4)).toEqual(["식비", "30,000원 × 20명"]);
  });

  it("합계는 SUM 수식, 결과값도 맞는다", () => {
    expect(at(8).cells[4]).toEqual({ formula: "SUM(E6:E7)", result: 4_000_000 });
    expect(at(11).cells[4]).toEqual({ formula: "SUM(E12)", result: 900_000 });
    expect(at(12).cells[4]).toEqual({ formula: "SUM(E13,E14)", result: 900_000 });
    expect(at(13).cells[6]).toEqual({ formula: "E13-F13", result: 150_000 });
    expect(at(16).cells.slice(4, 6)).toEqual([
      { formula: "SUM(E11,E15)", result: 900_000 },
      { formula: "SUM(F11,F15)", result: 650_000 },
    ]);
    expect(at(18).cells[4]).toEqual({ formula: "E8-E16", result: 3_100_000 });
  });

  it("비고에 종료·결제 시기·메모", () => {
    expect(at(7).cells[7]).toBe("종료 · 기업 후원");
    expect(at(15).cells[7]).toBe("봄·여름 반기만 · 이번 반기 0원 (평소 120,000원)");
  });
});

describe("budgetWorkbook", () => {
  it("두 시트를 쓰고 다시 읽힌다", async () => {
    const buf = await budgetWorkbook(fixture);
    // BUDGET_SAMPLE=/path/sample.xlsx npx vitest run budgetExport → 눈으로 볼 샘플 파일
    if (process.env.BUDGET_SAMPLE) (await import("node:fs")).writeFileSync(process.env.BUDGET_SAMPLE, buf);
    const sheets = readXlsx(buf);
    expect([...sheets.keys()]).toEqual(["예산안", "집행 내역"]);
    expect(sheets.get("예산안")![3]).toEqual(["대분류", "중분류", "소분류", "산출근거", "예산액", "집행액", "잔액", "비고"]);
    expect(sheets.get("집행 내역")![2]).toContain("MT 장보기");
  });
});
