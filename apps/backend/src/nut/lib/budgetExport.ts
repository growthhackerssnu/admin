// 반기 예산안을 엑셀로 내보낸다: '예산안'(수입 → 지출 대·중·소, 합계는 SUM 수식)과 '집행 내역'(회계 행).
// 입력은 getFinanceOverview 결과 그대로(필요한 필드만 본다). DB·네트워크 코드는 없다.
import ExcelJS from "exceljs";

type BudgetNodeIn = {
  id: string;
  name: string;
  parentId: string | null;
  level: "major" | "middle" | "minor";
  kind: string;
  budget: number;
  actual: number;
  order: number;
  amount: number;
  billing: string;
  offSeason: boolean;
  formulaExpression?: string;
  note?: string;
  closed?: boolean;
  closedByParent?: boolean;
};
type ParameterIn = { id: string; label: string; value: number; unit: string };

export type BudgetExportInput = {
  period: { label: string; start: string; end: string; asOf: string; operatingCohort: number };
  budgetTree: BudgetNodeIn[];
  incomeLines: Array<{ name: string; budget: number; actual: number; sortOrder: number; note?: string; closed: boolean }>;
  parameters: ParameterIn[];
  derivedParameters: ParameterIn[];
  ledger: Array<{
    date: string;
    type: string;
    bucket: string;
    detail: string;
    income: number;
    expense: number;
    balance: number;
    claimant?: string;
    note?: string;
  }>;
};

export type Formula = { formula: string; result: number };
export type Cell = string | number | Formula | null;
export type RowKind = "title" | "subtitle" | "blank" | "header" | "section" | "income" | "major" | "middle" | "minor" | "total";
export type SheetRow = { kind: RowKind; cells: Cell[] };

// 열: A 대분류 · B 중분류 · C 소분류 · D 산출근거 · E 예산액 · F 집행액 · G 잔액 · H 비고
export const COLUMNS = ["대분류", "중분류", "소분류", "산출근거", "예산액", "집행액", "잔액", "비고"];
export const HEADER_ROW = 4;
const LEVEL_COL = { major: 0, middle: 1, minor: 2 } as const;
const BILLING_LABEL: Record<string, string> = { spring: "봄·여름 반기만", fall: "가을·겨울 반기만", once: "이번 반기만" };
const FUNCTIONS: Record<string, string> = { round: "반올림", ceil: "올림", floor: "내림", min: "최소", max: "최대", abs: "절댓값" };

function withUnit(value: number, unit: string) {
  const number = value.toLocaleString("ko-KR");
  if (unit === "$") return `$${number}`;
  if (unit === "원/$") return `${number}원`;
  return `${number}${unit}`;
}

// 화면(BudgetView formulaWithValues)과 같은 산출근거: "20,000원 × 13명".
export function formulaText(expression: string, parameters: ParameterIn[]) {
  const values = new Map(parameters.map((p) => [p.id, withUnit(p.value, p.unit)]));
  return expression
    .replace(/[a-z][a-z0-9-]*|\d+(?:\.\d+)?/g, (token) =>
      /^\d/.test(token) ? Number(token).toLocaleString("ko-KR") : (values.get(token) ?? FUNCTIONS[token] ?? token),
    )
    .replaceAll("*", "×")
    .replaceAll("/", "÷");
}

const sum = (column: string, rows: number[]) => `SUM(${rows.map((r) => `${column}${r}`).join(",")})`;
const f = (formula: string, result: number): Formula => ({ formula, result });

// 예산안 시트의 행. 엑셀 행 번호 = 배열 index + 1.
export function budgetSheetRows(input: BudgetExportInput): SheetRow[] {
  const { period } = input;
  const params = [...input.parameters, ...input.derivedParameters];
  const rows: SheetRow[] = [
    { kind: "title", cells: [`GH ${period.label} 예산안`] },
    {
      kind: "subtitle",
      cells: [`기간 ${period.start} ~ ${period.end} · ${period.operatingCohort}기 운영팀 · 기준일 ${period.asOf}`],
    },
    { kind: "blank", cells: [] },
    { kind: "header", cells: COLUMNS },
  ];
  const next = () => rows.length + 1;
  const balance = (r: number, result: number) => f(`E${r}-F${r}`, result);

  // 수입
  rows.push({ kind: "section", cells: ["Ⅰ. 수입"] });
  const incomeRows: number[] = [];
  for (const line of [...input.incomeLines].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const r = next();
    incomeRows.push(r);
    const note = [line.closed && "종료", line.note].filter(Boolean).join(" · ") || null;
    rows.push({
      kind: "income",
      cells: [line.name, null, null, null, line.budget, line.actual, balance(r, line.budget - line.actual), note],
    });
  }
  const income = {
    budget: input.incomeLines.reduce((s, l) => s + l.budget, 0),
    actual: input.incomeLines.reduce((s, l) => s + l.actual, 0),
  };
  const incomeTotal = next();
  const range = (c: string) => (incomeRows.length ? `SUM(${c}${incomeRows[0]}:${c}${incomeRows.at(-1)})` : "0");
  rows.push({
    kind: "total",
    cells: ["수입 합계", null, null, null, f(range("E"), income.budget), f(range("F"), income.actual), balance(incomeTotal, income.budget - income.actual), null],
  });
  rows.push({ kind: "blank", cells: [] });

  // 지출: 대·중·소 트리. 상위 항목의 금액은 바로 아래 항목들의 SUM.
  // ponytail: kind가 expense인 항목만 싣는다(화면 '지출 예산' 합계와 같은 기준). 세금(tax) 항목이 생기면 섹션을 더한다.
  rows.push({ kind: "section", cells: ["Ⅱ. 지출"] });
  const expense = input.budgetTree.filter((n) => n.kind === "expense");
  const children = new Map<string | null, BudgetNodeIn[]>();
  expense.forEach((n) => children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]));
  children.forEach((list) => list.sort((a, b) => a.order - b.order));
  const visit = (node: BudgetNodeIn): number => {
    const r = next();
    const cells: Cell[] = Array(COLUMNS.length).fill(null);
    cells[LEVEL_COL[node.level]] = node.name;
    if (node.formulaExpression) cells[3] = formulaText(node.formulaExpression, params);
    cells[7] =
      [
        node.closed ? "종료" : node.closedByParent ? "상위 종료" : null,
        BILLING_LABEL[node.billing] && `${BILLING_LABEL[node.billing]}${node.offSeason ? ` · 이번 반기 0원 (평소 ${node.amount.toLocaleString("ko-KR")}원)` : ""}`,
        node.note,
      ]
        .filter(Boolean)
        .join(" · ") || null;
    rows.push({ kind: node.level, cells });
    const kids = (children.get(node.id) ?? []).map(visit);
    cells[4] = kids.length ? f(sum("E", kids), node.budget) : node.budget;
    cells[5] = kids.length ? f(sum("F", kids), node.actual) : node.actual;
    cells[6] = balance(r, node.budget - node.actual);
    return r;
  };
  const majors = (children.get(null) ?? []).map(visit);
  const majorNodes = children.get(null) ?? [];
  const spend = {
    budget: majorNodes.reduce((s, n) => s + n.budget, 0),
    actual: majorNodes.reduce((s, n) => s + n.actual, 0),
  };
  const expenseTotal = next();
  const majorSum = (c: string) => (majors.length ? sum(c, majors) : "0");
  rows.push({
    kind: "total",
    cells: ["지출 합계", null, null, null, f(majorSum("E"), spend.budget), f(majorSum("F"), spend.actual), balance(expenseTotal, spend.budget - spend.actual), null],
  });
  rows.push({ kind: "blank", cells: [] });
  const net = next();
  rows.push({
    kind: "total",
    cells: [
      "수지 차액 (수입 − 지출)",
      null,
      null,
      null,
      f(`E${incomeTotal}-E${expenseTotal}`, income.budget - spend.budget),
      f(`F${incomeTotal}-F${expenseTotal}`, income.actual - spend.actual),
      balance(net, income.budget - spend.budget - (income.actual - spend.actual)),
      null,
    ],
  });
  return rows;
}

const KRW = "#,##0;[Red]-#,##0";
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFBFBFBF" } },
  bottom: { style: "thin", color: { argb: "FFBFBFBF" } },
  left: { style: "thin", color: { argb: "FFBFBFBF" } },
  right: { style: "thin", color: { argb: "FFBFBFBF" } },
};
const ROW_STYLE: Partial<Record<RowKind, { fill?: string; bold?: boolean; color?: string }>> = {
  header: { fill: "FF1F3864", bold: true, color: "FFFFFFFF" },
  section: { fill: "FFD9E1F2", bold: true },
  major: { fill: "FFF2F2F2", bold: true },
  middle: { bold: true },
  total: { fill: "FFFFF2CC", bold: true },
};

export async function budgetWorkbook(input: BudgetExportInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "GH NUT";
  const ws = wb.addWorksheet("예산안", {
    views: [{ state: "frozen", ySplit: HEADER_ROW }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });
  ws.columns = [16, 18, 24, 42, 15, 15, 15, 36].map((width) => ({ width }));
  const last = COLUMNS.length;

  budgetSheetRows(input).forEach(({ kind, cells }, index) => {
    const row = ws.getRow(index + 1);
    if (kind === "blank") return;
    cells.forEach((value, col) => (row.getCell(col + 1).value = value));
    if (kind === "title" || kind === "subtitle" || kind === "section") {
      ws.mergeCells(index + 1, 1, index + 1, last);
      const cell = row.getCell(1);
      if (kind === "title") {
        cell.font = { bold: true, size: 16 };
        row.height = 28;
      }
      if (kind === "subtitle") cell.font = { color: { argb: "FF595959" } };
      if (kind !== "section") return;
    }
    const style = ROW_STYLE[kind];
    for (let col = 1; col <= last; col++) {
      const cell = row.getCell(col);
      cell.border = thin;
      cell.alignment = { vertical: "middle", wrapText: col === 4 || col === 8, horizontal: kind === "header" ? "center" : undefined };
      if (col >= 5 && col <= 7) cell.numFmt = KRW;
      if (style?.fill) cell.fill = fill(style.fill);
      if (style?.bold || style?.color) cell.font = { bold: style.bold, color: style.color ? { argb: style.color } : undefined };
    }
    if (kind === "total") {
      ws.mergeCells(index + 1, 1, index + 1, 4);
      row.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
    }
  });

  // 집행 내역: 회계 행을 날짜순으로. 필터로 예산 항목별로 볼 수 있다.
  const lw = wb.addWorksheet("집행 내역", {
    views: [{ state: "frozen", ySplit: 1 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" },
  });
  lw.columns = [
    { header: "날짜", width: 12 },
    { header: "구분", width: 8 },
    { header: "예산 항목", width: 22 },
    { header: "내용", width: 40 },
    { header: "수입", width: 14, style: { numFmt: KRW } },
    { header: "지출", width: 14, style: { numFmt: KRW } },
    { header: "잔액", width: 15, style: { numFmt: KRW } },
    { header: "청구자", width: 10 },
    { header: "비고", width: 30 },
  ];
  input.ledger.forEach((e) =>
    lw.addRow([e.date, e.type === "income" ? "수입" : "지출", e.bucket, e.detail, e.income || null, e.expense || null, e.balance, e.claimant ?? null, e.note ?? null]),
  );
  lw.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = fill("FF1F3864");
    cell.alignment = { horizontal: "center" };
  });
  lw.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 9 } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
