// 반기 예산안을 엑셀로 내보낸다. 모양은 옛 내부운영 시트(26-2H GH 내부운영)의 탭을 따른다.
//   예산안: 왼쪽에 계산 기준·수입·결산(예상), 오른쪽에 지출 No.|대분류|중분류|소분류|금액|비고.
//           중분류마다 소계, 대분류마다 합계(짙은 회색), 맨 끝 누계(검정). 합계는 SUM, 산출식 항목은 계산 기준 칸을 참조하는 수식.
//   결산안: 같은 모양에 금액 = 실제 쓴 돈, N열 잔액 = 예산안 금액 − 쓴 돈.
//   회계:   월|일시|내역|상세 내역|수입|지출|잔액|비고|선결제 후지급.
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
  // 부가세·인건비·원천징수세 줄의 프로젝트별 내역(화면의 하위 줄). 비고에 적는다.
  projectLines?: Array<{ name: string; budget: number; spent: number }>;
};
type ParameterIn = { id: string; label: string; value: number; unit: string; expression?: string };

export type BudgetExportInput = {
  period: { id: string; label: string };
  openingCash: number;
  currentCash: number;
  budgetTree: BudgetNodeIn[];
  incomeLines: Array<{ name: string; budget: number; actual: number; sortOrder: number; note?: string; closed: boolean; closedByParent?: boolean; groupId?: string | null }>;
  // 수입 대분류 순서(화면과 같은 순서로 적는다).
  incomeGroups?: Array<{ id: string }>;
  parameters: ParameterIn[];
  derivedParameters: ParameterIn[];
  ledger: Array<{
    date: string;
    bucket: string;
    detail: string;
    income: number;
    expense: number;
    claimant?: string;
    note?: string;
  }>;
};

export type Formula = { formula: string; result: number };
export type Value = string | number | Formula | null;
type Style =
  | "title" | "section" | "head" | "no" | "text" | "money"
  | "subLabel" | "subMoney" | "totalLabel" | "totalMoney" | "grandLabel" | "grandMoney"
  | "paramHead" | "paramLabel" | "paramValue" | "sumLabel" | "sumMoney" | "diffMoney"
  | "incomeMoney" | "incomeSum" | "expenseMoney";
export type Grid = { cells: Map<string, { value: Value; style: Style }>; merges: string[]; lastRow: number };

const BILLING_LABEL: Record<string, string> = { spring: "봄·여름 반기만", fall: "가을·겨울 반기만", once: "이번 반기만" };
const FUNCTIONS: Record<string, string> = { round: "반올림", ceil: "올림", floor: "내림", min: "최소", max: "최대", abs: "절댓값" };
// 산출식 함수 → 엑셀 함수(여는 글자, 닫는 글자). round는 정수로 반올림한다.
const EXCEL_FUNCTIONS: Record<string, [string, string]> = {
  round: ["ROUND(", ",0)"],
  // FLOOR.MATH·CEILING.MATH는 파일 안에서 _xlfn. 접두사가 없으면 엑셀이 #NAME?으로 깨뜨린다. INT는 어디서나 된다.
  floor: ["INT(", ")"],
  ceil: ["-INT(-(", "))"],
  abs: ["ABS(", ")"],
  min: ["MIN(", ")"],
  max: ["MAX(", ")"],
};

function withUnit(value: number, unit: string) {
  const number = value.toLocaleString("ko-KR");
  if (unit === "$") return `$${number}`;
  if (unit === "원/$") return `${number}원`;
  return `${number}${unit}`;
}

// 화면(BudgetView formulaWithValues)과 같은 산출근거: "30,000원 × 20명".
export function formulaText(expression: string, parameters: ParameterIn[]) {
  const values = new Map(parameters.map((p) => [p.id, withUnit(p.value, p.unit)]));
  return expression
    .replace(/[a-z][a-z0-9-]*|\d+(?:\.\d+)?/g, (token) =>
      /^\d/.test(token) ? Number(token).toLocaleString("ko-KR") : (values.get(token) ?? FUNCTIONS[token] ?? token),
    )
    .replaceAll("*", "×")
    .replaceAll("/", "÷");
}

// 산출식을 엑셀 수식으로: 변수 이름은 계산 기준 칸($D$7 등)으로. 못 옮기는 식이면 null(값을 그대로 쓴다).
export function excelFormula(expression: string, refs: Map<string, string>): string | null {
  const re = /\s+|[a-z][a-z0-9-]*\s*\(|[a-z][a-z0-9-]*|\d+(?:\.\d+)?|[-+*/(),]/g;
  const closers: string[] = [];
  let out = "";
  let pos = 0;
  for (let m = re.exec(expression); m; m = re.exec(expression)) {
    if (m.index !== pos) return null;
    pos = re.lastIndex;
    const token = m[0];
    if (/^\s+$/.test(token)) continue;
    if (/^[a-z].*\($/.test(token)) {
      const fn = EXCEL_FUNCTIONS[token.replace(/\s*\($/, "")];
      if (!fn) return null;
      out += fn[0];
      closers.push(fn[1]);
    } else if (token === "(") {
      out += "(";
      closers.push(")");
    } else if (token === ")") {
      const closer = closers.pop();
      if (!closer) return null;
      out += closer;
    } else if (/^[a-z]/.test(token)) {
      const ref = refs.get(token);
      if (!ref) return null;
      out += ref;
    } else out += token;
  }
  return pos === expression.length && !closers.length ? out : null;
}

const f = (formula: string, result: number): Formula => ({ formula, result });
const sumOf = (column: string, rows: number[]) => `SUM(${rows.map((r) => `${column}${r}`).join(",")})`;
const titleOf = (period: BudgetExportInput["period"]) =>
  /^\d{4}-[12]h$/.test(period.id) ? period.id.toUpperCase() : period.label;

// 시트 한 장(예산안 또는 결산안)의 칸. mode가 settlement면 금액은 실제 쓴 돈·들어온 돈.
export function budgetGrid(input: BudgetExportInput, mode: "budget" | "settlement"): Grid {
  const cells: Grid["cells"] = new Map();
  const merges: string[] = [];
  const put = (address: string, value: Value, style: Style) => cells.set(address, { value, style });
  const settle = mode === "settlement";
  const params = [...input.parameters, ...input.derivedParameters];

  put("B2", `${titleOf(input.period)} GH ${settle ? "결산안" : "예산안"}`, "title");
  merges.push(settle ? "B2:N3" : "B2:M3");

  // ---- 왼쪽: 계산 기준 (B:C 이름, D 값, E 단위). 산출식 수식이 이 칸을 참조한다.
  let row = 5;
  put(`B${row}`, "계산 기준", "paramHead");
  merges.push(`B${row}:C${row}`);
  put(`D${row}`, "값", "head");
  put(`E${row}`, "단위", "head");
  const refs = new Map<string, string>();
  params.forEach((p) => refs.set(p.id, `$D$${row + 1 + params.indexOf(p)}`));
  for (const p of params) {
    row++;
    put(`B${row}`, p.label, "paramLabel");
    merges.push(`B${row}:C${row}`);
    const formula = p.expression && excelFormula(p.expression, refs);
    put(`D${row}`, formula ? f(formula, p.value) : p.value, "paramValue");
    put(`E${row}`, p.unit, "paramValue");
  }

  // ---- 왼쪽: 수입
  row += 3;
  put(`B${row}`, "수 입", "section");
  merges.push(`B${row}:E${row}`);
  row++;
  ["No.", "내 역", "금 액 (원)", "비고"].forEach((label, i) => put(`${"BCDE"[i]}${row}`, label, "head"));
  const incomeRows: number[] = [];
  const groupOrder = new Map((input.incomeGroups ?? []).map((group, i) => [group.id, i]));
  const groupRank = (line: { groupId?: string | null }) => groupOrder.get(line.groupId ?? "") ?? groupOrder.size;
  [...input.incomeLines]
    .sort((a, b) => groupRank(a) - groupRank(b) || a.sortOrder - b.sortOrder)
    .forEach((line, i) => {
      row++;
      incomeRows.push(row);
      put(`B${row}`, i + 1, "no");
      put(`C${row}`, line.name, "text");
      put(`D${row}`, settle ? line.actual : line.budget, "incomeMoney");
      put(`E${row}`, [line.closed ? "잠금" : line.closedByParent && "상위 잠금", line.note].filter(Boolean).join(" / ") || null, "text");
    });
  row++;
  const incomeTotal = row;
  const income = input.incomeLines.reduce((s, l) => s + (settle ? l.actual : l.budget), 0);
  put(`B${row}`, "총 수 입", "sumLabel");
  merges.push(`B${row}:C${row}`);
  put(`D${row}`, f(incomeRows.length ? `SUM(D${incomeRows[0]}:D${incomeRows.at(-1)})` : "0", income), "incomeSum");
  put(`E${row}`, null, "sumLabel"); // 비고 칸 테두리가 끊기지 않게
  const settlementTop = row + 3;

  // ---- 오른쪽: 지출. 대분류 블록 = [중분류 블록(항목들 + 소계)]… + 합계, 맨 끝 누계.
  row = 5;
  put(`H${row}`, settle ? "지 출" : "지 출 ( 예 상 )", "section");
  merges.push(`H${row}:${settle ? "N" : "M"}${row}`);
  row++;
  ["No.", "대분류", "중분류", "소분류", "금 액 (원)", "비고", ...(settle ? ["잔액"] : [])].forEach((label, i) =>
    put(`${"HIJKLMN"[i]}${row}`, label, "head"),
  );
  const expense = input.budgetTree.filter((n) => n.kind === "expense");
  const children = new Map<string | null, BudgetNodeIn[]>();
  expense.forEach((n) => children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]));
  children.forEach((list) => list.sort((a, b) => a.order - b.order));
  const kidsOf = (n: BudgetNodeIn) => children.get(n.id) ?? [];

  let no = 0;
  const amount = (n: BudgetNodeIn) => (settle ? n.actual : n.budget);
  // 결산안 N열 잔액 = 예산안 같은 칸 − 쓴 돈(두 시트의 행 배치가 같다).
  const remaining = (r: number, result: number) => settle && put(`N${r}`, f(`'예산안'!L${r}-L${r}`, result), "diffMoney");
  const leafRow = (n: BudgetNodeIn) => {
    row++;
    put(`H${row}`, ++no, "no");
    put(`K${row}`, n.name, "text");
    const formula =
      !settle && !n.offSeason && n.formulaExpression ? excelFormula(n.formulaExpression, refs) : null;
    put(`L${row}`, formula ? f(`ROUND(${formula},0)`, n.budget) : amount(n), "money");
    const note = [
      n.closed ? "잠금" : n.closedByParent ? "상위 잠금" : null,
      n.formulaExpression && formulaText(n.formulaExpression, params),
      BILLING_LABEL[n.billing] &&
        `${BILLING_LABEL[n.billing]}${n.offSeason ? ` (이번 반기 0원, 평소 ${n.amount.toLocaleString("ko-KR")}원)` : ""}`,
      n.projectLines
        ? n.projectLines
            .map((line) => ({ name: line.name, value: settle ? line.spent : line.budget }))
            .filter((line) => line.value)
            .map((line) => `${line.name} ${line.value.toLocaleString("ko-KR")}원`)
            .join(", ")
        : n.note,
    ]
      .filter(Boolean)
      .join(" / ");
    put(`M${row}`, note || null, "text");
    remaining(row, n.budget - n.actual);
    return row;
  };
  // 중분류 블록: J열에 이름을 세로로 합치고 끝에 소계.
  const group = (name: string, leaves: BudgetNodeIn[]) => {
    const start = row + 1;
    const rows = leaves.map(leafRow);
    row++;
    put(`H${row}`, ++no, "no");
    put(`K${row}`, "소계", "subLabel");
    const total = leaves.reduce((s, n) => s + amount(n), 0);
    put(`L${row}`, f(rows.length > 1 ? `SUM(L${rows[0]}:L${rows.at(-1)})` : `SUM(L${rows[0]})`, total), "subMoney"); // 항목은 늘 붙어 있다
    put(`M${row}`, null, "subLabel"); // 비고 칸도 채워야 테두리가 끊기지 않는다
    remaining(row, leaves.reduce((s, n) => s + n.budget - n.actual, 0));
    put(`J${start}`, name, "text");
    if (row > start) merges.push(`J${start}:J${row}`);
    return row;
  };
  const totals: number[] = [];
  for (const major of children.get(null) ?? []) {
    const start = row + 1;
    const subtotals: number[] = [];
    const kids = kidsOf(major);
    if (!kids.length) subtotals.push(group(major.name, [major]));
    // 대분류 바로 아래 소분류(중분류 없이)는 대분류 이름으로 한 블록에 모은다(옛 시트의 '고정지출'처럼).
    let loose: BudgetNodeIn[] = [];
    const flush = () => {
      if (loose.length) subtotals.push(group(major.name, loose));
      loose = [];
    };
    for (const kid of kids) {
      if (kidsOf(kid).length) {
        flush();
        subtotals.push(group(kid.name, kidsOf(kid)));
      } else if (kid.level === "middle") {
        flush();
        subtotals.push(group(kid.name, [kid]));
      } else loose.push(kid);
    }
    flush();
    row++;
    put(`H${row}`, ++no, "no");
    put(`J${row}`, "합계", "totalLabel");
    merges.push(`J${row}:K${row}`);
    put(`L${row}`, f(sumOf("L", subtotals), amount(major)), "totalMoney");
    put(`M${row}`, null, "totalLabel");
    remaining(row, major.budget - major.actual);
    put(`I${start}`, major.name, "text");
    merges.push(`I${start}:I${row}`);
    totals.push(row);
  }
  row++;
  const grand = row;
  const majors = children.get(null) ?? [];
  const spend = majors.reduce((s, n) => s + amount(n), 0);
  put(`H${row}`, "누계", "grandLabel");
  merges.push(`H${row}:K${row}`);
  put(`L${row}`, f(totals.length ? sumOf("L", totals) : "0", spend), "grandMoney");
  put(`M${row}`, null, "grandLabel");
  remaining(row, majors.reduce((s, n) => s + n.budget - n.actual, 0));

  // ---- 왼쪽 아래: 결산 (수입 − 지출)
  row = settlementTop;
  put(`B${row}`, settle ? "결 산" : "결 산 ( 예 상 )", "section");
  merges.push(`B${row}:D${row}`);
  row++;
  put(`B${row}`, "내 역", "head");
  merges.push(`B${row}:C${row}`);
  put(`D${row}`, "금 액 (원)", "head");
  const lines: Array<[string, string, number, Style]> = [
    ["수 입", `$D$${incomeTotal}`, income, "incomeMoney"],
    ["지 출", `$L$${grand}`, spend, "expenseMoney"],
    ["합 계", `D${row + 1}-D${row + 2}`, income - spend, "diffMoney"],
  ];
  for (const [label, formula, result, style] of lines) {
    row++;
    put(`B${row}`, label, style === "diffMoney" ? "sumLabel" : "text");
    merges.push(`B${row}:C${row}`);
    put(`D${row}`, f(formula, result), style);
  }
  return { cells, merges, lastRow: Math.max(row, grand) };
}

// ---------- 스타일 (나눔고딕, 그핵 블루 톤: 머리글 옅은 남색, 합계 남색, 누계 짙은 남색) ----------
const FONT = "Nanum Gothic";
// 음수는 빨강. 잔액·결산 합계처럼 부호가 뜻을 가진 칸은 +초록 / −빨강. 수입은 초록, 지출 합계는 빨강 글자.
const KRW = "#,##0;[Red]-#,##0";
const SIGNED_KRW = "[Color10]+#,##0;[Red]-#,##0;0";
const GREEN = "FF1E7B34";
const RED = "FFC00000";
const LEDGER_KRW = '_([$₩-412]* #,##0_);[Red]_([$₩-412]* -#,##0_);_([$₩-412]* "-"??_);_(@_)';
// 그핵 블루(#01397C) 톤: 머리글은 옅은 남색, 합계는 남색, 누계는 짙은 남색, 테두리는 옅은 남색 선.
const NAVY = "FF01397C";
const NAVY_DEEP = "FF00244F";
const NAVY_TINT = "FFE6ECF2";
const NAVY_HEAD = "FFCCD8E5";
const thin = { style: "thin" as const, color: { argb: "FF9FB3CC" } };
const box: Partial<ExcelJS.Borders> = { top: thin, bottom: thin, left: thin, right: thin };
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const center: Partial<ExcelJS.Alignment> = { horizontal: "center", vertical: "middle", wrapText: true };
const right: Partial<ExcelJS.Alignment> = { horizontal: "right", vertical: "middle" };
const STYLES: Record<Style, { size: number; bold?: boolean; color?: string; bg?: string; money?: boolean; signed?: boolean; border?: boolean }> = {
  title: { size: 18, bold: true, bg: NAVY_TINT, color: NAVY },
  section: { size: 14, bold: true, bg: NAVY_HEAD, color: NAVY, border: true },
  head: { size: 12, bold: true, bg: NAVY_HEAD, color: NAVY, border: true },
  no: { size: 12, border: true },
  text: { size: 11, border: true },
  money: { size: 11, money: true, border: true },
  subLabel: { size: 11, bold: true, bg: NAVY_TINT, border: true },
  subMoney: { size: 12, bold: true, bg: NAVY_TINT, money: true, border: true },
  totalLabel: { size: 12, bold: true, bg: NAVY, color: "FFFFFFFF", border: true },
  totalMoney: { size: 12, bold: true, bg: NAVY, color: "FFFFFFFF", money: true, border: true },
  grandLabel: { size: 12, bold: true, bg: NAVY_DEEP, color: "FFFFFFFF", border: true },
  grandMoney: { size: 12, bold: true, bg: NAVY_DEEP, color: "FFFFFFFF", money: true, border: true },
  paramHead: { size: 11, bold: true, bg: NAVY, color: "FFFFFFFF", border: true },
  paramLabel: { size: 11, bold: true, bg: NAVY_TINT, border: true },
  paramValue: { size: 11, bold: true, border: true },
  sumLabel: { size: 12, bold: true, bg: NAVY_TINT, border: true },
  sumMoney: { size: 12, bold: true, money: true, border: true },
  diffMoney: { size: 11, bold: true, money: true, signed: true, border: true },
  incomeMoney: { size: 11, color: GREEN, money: true, border: true },
  incomeSum: { size: 12, bold: true, color: GREEN, money: true, border: true },
  expenseMoney: { size: 11, color: RED, money: true, border: true },
};
// 옛 시트 열 너비(A~N). N은 결산안 잔액.
const WIDTHS = [6.38, 15.25, 33.25, 16.38, 20.25, 43.13, 13.88, 11.38, 18.88, 18.88, 49, 16.38, 66.5, 16.38];

function writeGrid(ws: ExcelJS.Worksheet, grid: Grid) {
  ws.columns = WIDTHS.map((width) => ({ width }));
  for (const [address, { value, style }] of grid.cells) {
    const cell = ws.getCell(address);
    const s = STYLES[style];
    cell.value = value;
    cell.font = { name: FONT, size: s.size, bold: s.bold, color: s.color ? { argb: s.color } : undefined };
    if (s.bg) cell.fill = fill(s.bg);
    if (s.border) cell.border = box;
    if (s.money) cell.numFmt = s.signed ? SIGNED_KRW : KRW;
    const number = typeof value === "number" ? value : value && typeof value === "object" ? value.result : null;
    if (style === "paramValue" && number !== null) cell.numFmt = Number.isInteger(number) ? KRW : "#,##0.0#";
    cell.alignment = s.money ? right : center;
  }
  // 합친 칸의 나머지 칸에도 테두리·배경을 맞춘다(엑셀은 왼쪽 위 칸 스타일만 보여 주지 않는다).
  for (const range of grid.merges) {
    const [from, to] = range.split(":") as [string, string];
    const top = ws.getCell(from);
    const style = { font: top.font, fill: top.fill, border: top.border, alignment: top.alignment };
    const a = ws.getCell(from).fullAddress;
    const b = ws.getCell(to).fullAddress;
    for (let r = a.row; r <= b.row; r++)
      for (let c = a.col; c <= b.col; c++) if (r !== a.row || c !== a.col) Object.assign(ws.getCell(r, c), style);
    ws.mergeCells(range);
  }
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 22;
}

const printSetup: Partial<ExcelJS.PageSetup> = {
  paperSize: 9, // A4
  orientation: "landscape",
  fitToPage: true,
  fitToWidth: 1,
  fitToHeight: 0,
  horizontalCentered: true,
  margins: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0, footer: 0 },
};

export async function budgetWorkbook(input: BudgetExportInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "GH NUT";
  // 열 때 다시 계산한다(0인 결과는 exceljs가 캐시하지 않는다).
  wb.calcProperties.fullCalcOnLoad = true;
  for (const [name, mode] of [["예산안", "budget"], ["결산안", "settlement"]] as const) {
    const ws = wb.addWorksheet(name, { pageSetup: printSetup });
    writeGrid(ws, budgetGrid(input, mode));
  }

  // 회계: 옛 '회계' 탭 열 그대로. 잔액은 기초 잔액에서 이어지는 수식.
  const lw = wb.addWorksheet("회계", { views: [{ state: "frozen", ySplit: 5 }], pageSetup: { ...printSetup, horizontalCentered: false } });
  lw.columns = [1.88, 7.38, 13, 31.38, 31.38, 18.88, 18.88, 18.88, 35.63, 24.13].map((width) => ({ width }));
  const font = { name: FONT, size: 11 };
  const title = lw.getCell("B2");
  title.value = `${titleOf(input.period)} GH 회계`;
  title.font = { name: FONT, size: 17, bold: true, color: { argb: NAVY } };
  title.fill = fill(NAVY_TINT);
  title.alignment = center;
  lw.mergeCells("B2:J3");
  const head = lw.getRow(5);
  head.height = 22.5;
  ["월", "일시", "내역", "상세 내역", "수입 (원)", "지출 (원)", "잔액 (원)", "비고", "선결제 후지급"].forEach((label, i) => {
    const cell = head.getCell(i + 2);
    cell.value = label;
    cell.font = { ...font, bold: true, color: { argb: NAVY } };
    cell.fill = fill(NAVY_HEAD);
    cell.alignment = center;
  });
  // 기초 잔액 + 지난 반기에서 이어진 돈. 마지막 줄이 지금 통장 잔액이 된다.
  const opening = input.currentCash - input.ledger.reduce((sum, e) => sum + e.income - e.expense, 0);
  let balance = opening;
  input.ledger.forEach((e, i) => {
    const r = 6 + i;
    balance += e.income - e.expense;
    const row = lw.getRow(r);
    row.values = [
      null, // A
      f(`MONTH(C${r})`, Number(e.date.slice(5, 7))),
      new Date(`${e.date}T00:00:00Z`),
      e.bucket,
      e.detail,
      e.income || null,
      e.expense || null,
      f(i ? `H${r - 1}+F${r}-G${r}` : `${opening}+F${r}-G${r}`, balance),
      e.note ?? null,
      e.claimant ?? null,
    ];
    row.eachCell((cell, col) => {
      cell.font = font;
      if (col === 3) cell.numFmt = "yyyy. M. d";
      if (col >= 6 && col <= 8) cell.numFmt = LEDGER_KRW;
      if (col === 6) cell.font = { ...font, color: { argb: GREEN } };
      if (col === 7) cell.font = { ...font, color: { argb: RED } };
      if (col !== 4 && col < 6) cell.alignment = { horizontal: "center" };
      if (col >= 9) cell.alignment = { horizontal: "center" };
    });
  });
  lw.autoFilter = { from: { row: 5, column: 2 }, to: { row: 5, column: 10 } };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
