import { describe, expect, it } from "vitest";
import { budgetGrid, budgetWorkbook, excelFormula, formulaText, type BudgetExportInput } from "./budgetExport";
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
  period: { id: "2026-2h", label: "2026-2 · 19기 운영팀 임기" },
  openingCash: 1_000_000,
  currentCash: 0,
  incomeLines: [
    { name: "회비", budget: 3_000_000, actual: 2_400_000, sortOrder: 0, closed: false },
    { name: "후원금", budget: 1_000_000, actual: 0, sortOrder: 1, closed: true, note: "기업 후원" },
  ],
  parameters: [
    { id: "dues", label: "1인당 식비", value: 30000, unit: "원" },
    { id: "a", label: "19기", value: 12, unit: "명" },
    { id: "b", label: "20기", value: 8, unit: "명" },
  ],
  derivedParameters: [{ id: "people", label: "총원", value: 20, unit: "명", expression: "a + b" }],
  budgetTree: [
    node({ id: "m1", name: "행사비", level: "major", budget: 1_000_000, actual: 650_000, order: 1 }),
    node({ id: "md1", name: "MT", level: "middle", parentId: "m1", budget: 900_000, actual: 650_000 }),
    node({ id: "s1", name: "식비", parentId: "md1", budget: 600_000, actual: 500_000, formulaExpression: "round(dues * people)", order: 1 }),
    node({ id: "s2", name: "숙소", parentId: "md1", budget: 300_000, actual: 150_000, order: 0, note: "펜션" }),
    node({ id: "md2", name: "스터디 지원비", level: "middle", parentId: "m1", budget: 100_000, order: 2 }),
    node({ id: "m0", name: "고정지출", level: "major", budget: 70_000, actual: 70_000, order: 0 }),
    node({ id: "s3", name: "Slack", parentId: "m0", budget: 50_000, actual: 50_000 }),
    node({ id: "s4", name: "도메인", parentId: "m0", budget: 20_000, actual: 20_000, order: 1 }),
    node({ id: "m2", name: "구독료", level: "major", order: 2, billing: "spring", offSeason: true, amount: 120_000 }),
    node({ id: "x", name: "수입 항목", level: "major", kind: "income", budget: 5, order: 3 }),
  ],
  ledger: [
    { date: "2026-07-10", bucket: "회비", detail: "7월 회비", income: 2_400_000, expense: 0 },
    { date: "2026-08-01", bucket: "식비", detail: "MT 장보기", income: 0, expense: 500_000, claimant: "김지원" },
  ],
};

fixture.currentCash = fixture.ledger.reduce((cash, entry) => cash + entry.income - entry.expense, fixture.openingCash);

describe("산출식", () => {
  const refs = new Map([["dues", "$D$6"], ["people", "$D$9"]]);
  it("화면과 같은 산출근거 글자", () => {
    expect(formulaText("dues * people / 2", [...fixture.parameters, ...fixture.derivedParameters])).toBe("30,000원 × 20명 ÷ 2");
  });
  it("엑셀 수식으로 옮긴다(함수·괄호 포함), 모르는 이름이면 null", () => {
    expect(excelFormula("round(dues * people) + ceil((people + 1) / 2)", refs)).toBe(
      "ROUND($D$6*$D$9,0)+-INT(-(($D$9+1)/2))",
    );
    // FLOOR.MATH·CEILING.MATH는 _xlfn. 없이 쓰면 엑셀에서 #NAME?이 된다 — 어디서나 되는 INT로.
    expect(excelFormula("floor(people / 3)", refs)).toBe("INT($D$9/3)");
    expect(excelFormula("dues * nobody", refs)).toBeNull();
  });
});

describe("budgetGrid 예산안", () => {
  const { cells, merges } = budgetGrid(fixture, "budget");
  const v = (a: string) => cells.get(a)?.value;

  it("제목·계산 기준(계산값은 수식)", () => {
    expect(v("B2")).toBe("2026-2H GH 예산안");
    expect(v("B9")).toBe("총원");
    expect(v("D9")).toEqual({ formula: "$D$7+$D$8", result: 20 });
  });

  it("지출: 대분류 블록 → 중분류 소계 → 합계 → 누계, 이름은 세로로 합친다", () => {
    expect(["H6", "I6", "J6", "K6", "L6", "M6"].map(v)).toEqual(["No.", "대분류", "중분류", "소분류", "금 액 (원)", "비고"]);
    // 고정지출: 중분류 없는 소분류는 대분류 이름으로 묶는다
    expect([v("I7"), v("J7"), v("K7"), v("K8"), v("K9")]).toEqual(["고정지출", "고정지출", "Slack", "도메인", "소계"]);
    expect(v("L9")).toEqual({ formula: "SUM(L7:L8)", result: 70_000 });
    expect(v("J10")).toBe("합계");
    expect(merges).toEqual(expect.arrayContaining(["J7:J9", "I7:I10", "J10:K10", "J11:J13", "J14:J15", "I11:I16", "H20:K20"]));
    // 산출식 항목은 계산 기준 칸을 참조하는 수식, 비고에 산출근거
    expect([v("K11"), v("K12")]).toEqual(["숙소", "식비"]);
    expect(v("L12")).toEqual({ formula: "ROUND(ROUND($D$6*$D$9,0),0)", result: 600_000 });
    expect(v("M12")).toBe("반올림(30,000원 × 20명)");
    expect(v("K14")).toBe("스터디 지원비");
    expect(v("L16")).toEqual({ formula: "SUM(L13,L15)", result: 1_000_000 });
    expect(v("M17")).toBe("봄·여름 반기만 (이번 반기 0원, 평소 120,000원)");
    expect(v("L20")).toEqual({ formula: "SUM(L10,L16,L19)", result: 1_070_000 });
    expect([v("H7"), v("H19")]).toEqual([1, 13]);
  });

  it("수입·결산(예상)", () => {
    expect([v("C14"), v("D15"), v("E15")]).toEqual(["회비", 1_000_000, "잠금 / 기업 후원"]);
    expect(v("D16")).toEqual({ formula: "SUM(D14:D15)", result: 4_000_000 });
    expect(v("B19")).toBe("결 산 ( 예 상 )");
    expect([v("D21"), v("D22"), v("D23")]).toEqual([
      { formula: "$D$16", result: 4_000_000 },
      { formula: "$L$20", result: 1_070_000 },
      { formula: "D21-D22", result: 2_930_000 },
    ]);
  });
});

describe("budgetGrid 결산안", () => {
  const { cells } = budgetGrid(fixture, "settlement");
  const v = (a: string) => cells.get(a)?.value;
  it("금액은 쓴 돈, N열 잔액은 예산안 − 쓴 돈", () => {
    expect(v("B2")).toBe("2026-2H GH 결산안");
    expect(v("N6")).toBe("잔액");
    expect(v("L12")).toBe(500_000);
    expect(v("N12")).toEqual({ formula: "'예산안'!L12-L12", result: 100_000 });
    expect(v("N20")).toEqual({ formula: "'예산안'!L20-L20", result: 350_000 });
    expect(v("D14")).toBe(2_400_000);
  });
});

describe("budgetWorkbook", () => {
  it("예산안·결산안·회계를 쓰고 다시 읽힌다", async () => {
    const buf = await budgetWorkbook(fixture);
    // BUDGET_SAMPLE=/path/sample.xlsx npx vitest run budgetExport → 눈으로 볼 샘플 파일
    if (process.env.BUDGET_SAMPLE) (await import("node:fs")).writeFileSync(process.env.BUDGET_SAMPLE, buf);
    const sheets = readXlsx(buf);
    expect([...sheets.keys()]).toEqual(["예산안", "결산안", "회계"]);
    expect(sheets.get("회계")![4]).toEqual(["", "월", "일시", "내역", "상세 내역", "수입 (원)", "지출 (원)", "잔액 (원)", "비고", "선결제 후지급"]);
    expect(sheets.get("회계")![6]!.slice(1, 9)).toEqual(["8", expect.any(String), "식비", "MT 장보기", "", "500000", "2900000", ""]);
  });
});

describe("프로젝트에서 계산한 줄", () => {
  it("비고에 프로젝트별 금액(예산안은 예산, 결산안은 쓴 돈, 0원은 뺀다)", () => {
    const input: BudgetExportInput = {
      ...fixture,
      budgetTree: [
        node({ id: "p", name: "인건비", level: "major", budget: 4_000_000, actual: 1_000_000 }),
        node({
          id: "p1",
          name: "프로젝트 인건비",
          parentId: "p",
          budget: 4_000_000,
          actual: 1_000_000,
          note: "예전 손 메모",
          projectLines: [
            { name: "인포시즈", budget: 4_000_000, spent: 990_000 },
            { name: "프로젝트 미연결", budget: 0, spent: 10_000 },
          ],
        }),
      ],
    };
    const note = (mode: "budget" | "settlement") =>
      [...budgetGrid(input, mode).cells.entries()].find(([, cell]) => typeof cell.value === "string" && cell.value.startsWith("인포시즈"))?.[1].value;
    expect(note("budget")).toBe("인포시즈 4,000,000원");
    expect(note("settlement")).toBe("인포시즈 990,000원, 프로젝트 미연결 10,000원");
  });
  it("소계·합계·누계 줄에도 비고 칸이 있어 테두리가 끊기지 않는다", () => {
    const grid = budgetGrid(fixture, "budget");
    const labels = ["소계", "합계", "누계"];
    const rows = [...grid.cells.entries()]
      .filter(([, cell]) => labels.includes(String(cell.value)))
      .map(([address]) => Number(address.replace(/[A-Z]+/, "")));
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) expect(grid.cells.has(`M${row}`), `M${row}`).toBe(true);
  });
});
