import { prisma } from "@/lib/prisma";
import { allContractNumbers, businessPayments, vatForecast, withholdingForecast } from "./contracts";
import { toPayMethod, type PayMethod } from "./payMethod";
import { guessOverseas, SERVICE_BUCKET, withCurrentBucket } from "./financeRepository";

// 세금 탭. 회계연도(사업연도)는 12월 1일 ~ 11월 30일이라 운영팀 반기와 다르다.
// 회계연도 N = (N-1)년 12월 1일 ~ N년 11월 30일. 계산은 모든 반기의 회계 행을 날짜로 모아서 한다.
// 수익·비용이 과세 대상인지는 회계 행의 세금 분류(taxClass)를 따른다 — 세금 탭에서 바로 고칠 수 있다.

const toNumber = (value: bigint | number | null | undefined) => Number(value ?? 0);
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
const utc = (value: string) => new Date(`${value}T00:00:00Z`);

// 학회가 세금 계산을 시작하는 날. 첫 회계연도(FY2026)만 이날부터 11월 30일까지이고,
// 그 전 거래는 어떤 세금에도 넣지 않는다.
export const TAX_START = "2026-10-11";
const FIRST_FISCAL_YEAR = 2026;

export function fiscalYearRange(fy: number) {
  const start = `${fy - 1}-12-01`;
  return { start: start < TAX_START ? TAX_START : start, end: `${fy}-11-30` };
}

// 법인세에 넣을 거래인지. 세금 계산 시작일 전 거래는 빼지만, 법인카드로 낸 돈은 법인의 지출이라
// 시작일 전이어도 그 회계연도(12월 1일부터)의 손금으로 넣는다.
export function countsForFiscalYear(date: string, fy: number, bizCard: boolean) {
  const { start, end } = fiscalYearRange(fy);
  return date <= end && (date >= start || (bizCard && date >= `${fy - 1}-12-01`));
}

// 선수금: 다음 회계연도에 받을 돈이 미리 들어온 거래(예: 12월분이 11월에 입금). 표시한 거래는
// 입금된 회계연도에서 빼고 다음 회계연도의 수익으로 센다. 표시는 tax_inputs의 `deferred:<id>` 키에 둔다.
export function countsWithDeferral(date: string, fy: number, bizCard: boolean, deferred: boolean) {
  return deferred ? countsForFiscalYear(date, fy - 1, bizCard) : countsForFiscalYear(date, fy, bizCard);
}

// 학회 돈으로 직접 낸 지출(법인카드·법인계좌이체)인지. 개인카드는 회원이 먼저 낸 것이라 아니다.
const paidByCorp = (claim?: { payMethod: string }) => !!claim && toPayMethod(claim.payMethod) !== "personal_card";

// 부가세 매입세액 자동 계산. 과세 사업에 쓴 지출(손금 분류)의 합계금액에는 부가세 10/110이 들어 있다고 본다.
// 법인카드는 카드 전표가 증빙이라 그대로 넣는다. 개인카드·법인계좌이체는 세금계산서·지출증빙을 받았다고
// 체크한 것만 넣는다. 인건비·세금·사업소득 지급 등은 손금 분류가 아니거나 부가세가 없어 이미 걸러진다.
// 직접 적은 거래는 결제 수단을 모르니 법인이 낸 것으로 본다.
// 홈택스 표준손익계산서의 계정(코드는 홈택스 화면 기준).
// ponytail: 거래마다 계정을 고르지 않고 예산 항목·내용 글자로 나눈다. 틀리는 게 늘면 거래에 계정 칸을 둔다.
export type Account = { code: string; name: string };
// 해외 서비스(국외 간편사업자)는 세금계산서를 못 주므로 카드로 내도 매입세액 공제가 안 된다.
// 프로젝트 기술지원비는 대부분 해외 AI API다. 국내 서비스로 아는 것만 국내로 둔다.
export function accountOf(row: { type: string; taxClass: string; bucket: string; detail: string; contractId?: string | null; overseas?: boolean | null }): Account | null {
  if (row.type === "income") {
    if (row.taxClass !== "taxable_gain") return null; // 비과세 수익(법인화 전 돈 등)은 손익에 안 넣는다
    if (/이자|캐시백/.test(row.detail)) return { code: "131", name: "이자수익" };
    // 학회원 벌금(출석·퀘스트): 용역의 대가가 아니라 회칙 위반에 따른 돈이라 매출이 아닌 영업외수익이고 부가세도 없다.
    if (/벌금/.test(row.bucket) || /벌금/.test(row.detail)) return { code: "172", name: "위약금·보상금·배상금수익" };
    return { code: "025", name: "국내기타매출(용역매출)" };
  }
  if (row.taxClass === "tax") return { code: "090", name: "세금과공과" };
  if (row.contractId || /용역비/.test(row.detail)) return { code: "220", name: "인적용역비" };
  if (/택시/.test(row.detail)) return { code: "080", name: "여비교통비" };
  if (/알럼나이/.test(row.bucket)) return { code: "085", name: "기업업무추진비" };
  if (SERVICE_BUCKET.test(row.bucket)) {
    // 청구서에서 국내·해외를 골랐으면 그걸 쓰고, 아니면 내용으로 추정한다.
    const foreign = row.overseas ?? guessOverseas(row.detail, row.bucket);
    return foreign ? { code: "106", name: "해외지급수수료" } : { code: "105", name: "국내지급수수료" };
  }
  if (/팀 지원비$/.test(row.bucket) && /프로젝트/.test(row.bucket)) return { code: "124", name: "회의비" };
  return { code: "079", name: "복리후생비" };
}

// 매입세액 공제가 안 되는 지출: 택시(여객운송업, 부가가치세법 시행령 제88조⑤), 기업업무추진비(법 제39조①6),
// 해외 서비스(세금계산서 없음).
const NO_INPUT_TAX = new Set(["080", "085", "106"]);
/** 부가세 과세 매출(표준손익계산서 025)인 수입. 이자·벌금 같은 영업외수익은 부가세가 없다. */
export const isVatSale = (row: { taxClass: string; bucket?: string; detail?: string; contractId?: string | null }) =>
  accountOf({ type: "income", taxClass: row.taxClass, bucket: row.bucket ?? "", detail: row.detail ?? "", contractId: row.contractId })?.code === "025";

export const inputTaxEligible = (row: { taxClass: string; payMethod?: PayMethod; taxInvoice?: boolean; detail?: string; bucket?: string; overseas?: boolean }) =>
  row.taxClass === "tax_deductible_expense" &&
  !NO_INPUT_TAX.has(accountOf({ type: "expense", taxClass: row.taxClass, bucket: row.bucket ?? "", detail: row.detail ?? "", overseas: row.overseas })?.code ?? "") &&
  (row.payMethod === undefined || row.payMethod === "biz_card" || row.taxInvoice === true);

export function autoInputTax(
  rows: Array<{ expense: number; taxClass: string; payMethod?: PayMethod; taxInvoice?: boolean; detail?: string; bucket?: string; overseas?: boolean }>,
) {
  const eligible = rows.filter(inputTaxEligible);
  const spend = eligible.reduce((total, row) => total + row.expense, 0);
  return { spend, count: eligible.length, tax: Math.floor((spend * 10) / 110) };
}

// 법인세에서 뺄 부가세. 매출 부가세는 "입금액에 부가세 포함"인 기만 입금액의 1/11(공급가액과의 차이),
// 매입세액은 직접 고친 값이 있으면 그것, 없으면 autoInputTax와 같은 규칙.
export function vatToExclude(
  rows: Array<{ income: number; expense: number; taxClass: string; payMethod?: PayMethod; taxInvoice?: boolean; detail?: string; bucket?: string; overseas?: boolean }>,
  included: boolean,
  manualInputTax?: number,
) {
  const receipts = rows.filter(isVatSale).reduce((total, row) => total + row.income, 0);
  return {
    output: included ? receipts - Math.round(receipts / 1.1) : 0,
    input: manualInputTax ?? autoInputTax(rows).tax,
  };
}

export function fiscalYearOf(date: string) {
  const [year, month] = date.split("-").map(Number);
  return month === 12 ? year! + 1 : year!;
}

// 법인세율: 2026년 1월 1일 이후 시작하는 사업연도부터 구간별 1%p 인상(2025.12 개정 법인세법 제55조).
// 첫 사업연도(FY2026)는 2026-10-11에 시작하므로 처음부터 새 세율이다. 종전 세율은 그 전 날짜용으로만 남겨 둔다.
const BRACKETS = {
  before2026: [
    { upTo: 200_000_000, rate: 0.09 },
    { upTo: 20_000_000_000, rate: 0.19 },
    { upTo: 300_000_000_000, rate: 0.21 },
    { upTo: Infinity, rate: 0.24 },
  ],
  from2026: [
    { upTo: 200_000_000, rate: 0.1 },
    { upTo: 20_000_000_000, rate: 0.2 },
    { upTo: 300_000_000_000, rate: 0.22 },
    { upTo: Infinity, rate: 0.25 },
  ],
};

export function corporateTax(taxBase: number, fyStart: string) {
  const brackets = fyStart >= "2026-01-01" ? BRACKETS.from2026 : BRACKETS.before2026;
  let tax = 0;
  let lower = 0;
  const lines: Array<{ from: number; to: number; rate: number; tax: number }> = [];
  for (const bracket of brackets) {
    if (taxBase <= lower) break;
    const portion = Math.min(taxBase, bracket.upTo) - lower;
    const part = Math.floor(portion * bracket.rate);
    lines.push({ from: lower, to: Math.min(taxBase, bracket.upTo), rate: bracket.rate, tax: part });
    tax += part;
    lower = bracket.upTo;
  }
  return { tax, lines, rates: brackets.map((bracket) => bracket.rate) };
}

// 원천징수: 사업소득 3%(+지방 0.3%), 기타소득은 필요경비 60% 뒤 20%(+지방 2%) = 지급액의 8.8%.
export function withholding(businessPaid: number, otherPaid: number) {
  const businessNational = Math.floor((businessPaid * 0.03) / 10) * 10;
  const otherNational = Math.floor((otherPaid * 0.4 * 0.2) / 10) * 10;
  return {
    business: { paid: businessPaid, national: businessNational, local: Math.floor(businessNational * 0.1 / 10) * 10 },
    other: { paid: otherPaid, national: otherNational, local: Math.floor(otherNational * 0.1 / 10) * 10 },
  };
}

// ── 신고·납부 기한 ──
// 기한이 토·일·공휴일이면 그다음 날로 미뤄진다(국세기본법 제5조①, 지방세기본법 제24조).
// ponytail: 양력 고정 공휴일만 안다. 설·추석·대체·임시공휴일 근처 기한은 홈택스 공지로 확인.
const FIXED_HOLIDAYS = ["01-01", "03-01", "05-05", "06-06", "08-15", "10-03", "10-09", "12-25"];
export function nextBusinessDay(date: string) {
  let day = utc(date);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6 || FIXED_HOLIDAYS.includes(dateOnly(day).slice(5)))
    day = new Date(day.getTime() + 86_400_000);
  return dateOnly(day);
}
const pad = (value: number) => String(value).padStart(2, "0");
// month는 1~12를 넘어도 된다(13 = 다음 해 1월).
const monthDay = (year: number, month: number, day: number | "last") => {
  const date = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(day === "last" ? last : day)}`;
};

export type Deadline = { label: string; date: string; note?: string };

// 법인세(법인세법 제60조): 사업연도 종료일이 속하는 달의 말일부터 3개월 → 11월 결산이면 다음 해 2월 말.
// 지방소득세 법인분(지방세법 제103조의23): 4개월 → 3월 말, 위택스/홈택스 연계.
// 중간예납(법인세법 제63조): 사업연도 첫 6개월(12~5월)분을 그 기간이 끝난 뒤 2개월 안(7월 말)에. 신설법인의 첫
// 사업연도는 없고, 직전 사업연도 중소기업으로 계산한 중간예납세액이 50만원 미만이면 내지 않는다.
export function corporateDeadlines(fy: number): Deadline[] {
  return [
    ...(fy > FIRST_FISCAL_YEAR
      ? [{ label: "법인세 중간예납", date: nextBusinessDay(`${fy}-07-31`), note: "직전 사업연도 산출세액 기준 계산액이 50만원 미만(중소기업)이면 면제" }]
      : []),
    { label: "법인세 신고·납부", date: nextBusinessDay(monthDay(fy + 1, 2, "last")) },
    { label: "지방소득세(법인분) 신고·납부", date: nextBusinessDay(`${fy + 1}-03-31`), note: "위택스 또는 홈택스 연계" },
  ];
}

// 부가세(부가가치세법 제48·49조): 예정신고기간(1~3월·7~9월) 끝나고 25일, 과세기간 끝나고 25일 안에 신고·납부.
export function vatSchedule(key: string) {
  const year = Number(key.slice(0, 4));
  const first = key.endsWith("-1");
  return {
    prelimEnd: first ? `${year}-03-31` : `${year}-09-30`,
    prelimDue: nextBusinessDay(first ? `${year}-04-25` : `${year}-10-25`),
    due: nextBusinessDay(first ? `${year}-07-25` : `${year + 1}-01-25`),
  };
}

// 원천세(소득세법 제128조): 지급한 달의 다음 달 10일. 반기별 납부 승인(상시고용 20명 이하)이면 7월 10일·1월 10일.
// 간이지급명세서(소득세법 제164조의3): 사업소득·인적용역 기타소득은 지급한 달의 다음 달 말일.
export function withholdingDue(month: string, semiannual: boolean) {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  if (semiannual) return nextBusinessDay(mon <= 6 ? `${year}-07-10` : `${year + 1}-01-10`);
  return nextBusinessDay(monthDay(year, mon + 1, 10));
}
export function simpleStatementDue(month: string) {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  return nextBusinessDay(monthDay(year, mon + 1, "last"));
}
// 지급명세서(소득세법 제164조): 지급한 해의 다음 해 — 사업소득 3월 10일, 기타소득 2월 말일.
// 사업소득은 간이지급명세서를 매월 모두 냈으면 지급명세서를 따로 내지 않는다.
export function annualStatementDue(year: number) {
  return {
    business: nextBusinessDay(`${year + 1}-03-10`),
    other: nextBusinessDay(monthDay(year + 1, 2, "last")),
  };
}

// 회계연도에 들어가는 달(YYYY-MM). 원천세는 지급한 달 단위로 신고한다.
export function monthsBetween(start: string, end: string) {
  const months: string[] = [];
  for (let [year, mon] = start.split("-").map(Number) as [number, number]; `${year}-${pad(mon)}` <= end.slice(0, 7); ) {
    months.push(`${year}-${pad(mon)}`);
    mon += 1;
    if (mon > 12) [year, mon] = [year + 1, 1];
  }
  return months;
}

// 달마다 그 달 원천세와 기한을 낸다. 사업소득은 회계 내역의 용역비 지급에서 계산한 받는 사람별 지급액(business),
// 기타소득은 직접 적은 지급액(wh:<YYYY-MM>:other-paid). 사업소득 원천세는 사람마다 떼므로 사람별 세액을 더한다.
export type BusinessMonth = { paid: number; people: number; lines: Array<{ name: string; project?: string; paid: number; tax: number }> };
export function withholdingByMonth(
  stored: Map<string, number>,
  months: string[],
  semiannual: boolean,
  business: Map<string, BusinessMonth> = new Map(),
) {
  return months.map((month) => {
    const lines = business.get(month)?.lines ?? [];
    const perLine = lines.map((line) => withholding(line.paid, 0).business);
    return {
      month,
      due: withholdingDue(month, semiannual),
      simpleDue: simpleStatementDue(month),
      business: {
        paid: perLine.reduce((total, line) => total + line.paid, 0),
        national: perLine.reduce((total, line) => total + line.national, 0),
        local: perLine.reduce((total, line) => total + line.local, 0),
      },
      people: business.get(month)?.people ?? 0,
      lines,
      other: withholding(0, stored.get(`wh:${month}:other-paid`) ?? 0).other,
    };
  });
}

// 원천세 탭의 사업소득: 인건비 항목(이름이 '인건비'이거나 '인건비' 아래인 가장 아래 지출 항목, 모든 반기)의 지출 거래.
async function payrollEntries(start: string, end: string) {
  const nodes = await prisma.nutBudgetNode.findMany({ where: { kind: "expense" }, select: { id: true, name: true, parentId: true } });
  const nameOf = new Map(nodes.map((node) => [node.id, node.name.trim()]));
  const parents = new Set(nodes.map((node) => node.parentId));
  const ids = nodes
    .filter((node) => !parents.has(node.id) && (node.name.trim() === "인건비" || (node.parentId !== null && nameOf.get(node.parentId) === "인건비")))
    .map((node) => node.id);
  const names = [...new Set(ids.map((id) => nameOf.get(id)!))];
  const rows = await prisma.nutLedgerEntry.findMany({
    where: {
      transactionDate: { gte: utc(start), lte: utc(end) },
      expense: { gt: 0 },
      OR: [{ budgetNodeId: { in: ids } }, { budgetNodeId: null, bucket: { in: names } }],
    },
    select: { transactionDate: true, contractId: true, detail: true, expense: true },
  });
  return rows.map((row) => ({ date: dateOnly(row.transactionDate), contractId: row.contractId, detail: row.detail, expense: toNumber(row.expense) }));
}

// 원천세 탭은 회계연도와 상관없이, 신고·납부 기한이 이번 달이나 다음 달인 지급분만 보여준다.
// 매달 신고면 지난달·이번 달 지급분, 반기별 납부 승인이면 다가오는 7.10·1.10에 낼 반기 지급분. 세금 계산 시작 전 달은 뺀다.
export function withholdingWindow(today: string, semiannual: boolean) {
  const [year, mon] = today.split("-").map(Number) as [number, number];
  const thisMonth = today.slice(0, 7);
  const nextMonth = mon === 12 ? `${year + 1}-01` : `${year}-${pad(mon + 1)}`;
  return monthsBetween(`${year - 1}-${pad(mon)}-01`, today).filter((month) => {
    const due = withholdingDue(month, semiannual).slice(0, 7);
    return month >= TAX_START.slice(0, 7) && (due === thisMonth || due === nextMonth);
  });
}

// 세금 탭에서 저장할 수 있는 키.
export const TAX_INPUT_KEY =
  /^(fy:\d{4}:(business-paid|other-paid)|vat:\d{4}-[12]:(input-tax|vat-included)|wh:\d{4}-(0[1-9]|1[0-2]):(business-paid|other-paid)|wh:semiannual|deferred:[A-Za-z0-9_-]+)$/;

async function inputs(keys: string[]) {
  const rows = await prisma.nutTaxInput.findMany({ where: { key: { in: keys } } });
  return new Map(rows.map((row) => [row.key, row.value]));
}

// value가 null이면 직접 입력한 값을 지워서 자동 계산으로 되돌린다.
export async function setTaxInput(key: string, value: number | null) {
  if (value === null) {
    await prisma.nutTaxInput.deleteMany({ where: { key } });
    return;
  }
  await prisma.nutTaxInput.upsert({ where: { key }, update: { value }, create: { key, value } });
}

// 이월결손금 공제: 남은 결손금(lossIn)을 이번 소득(income, 결손이면 음수)만큼 쓰고, 이번 결손은 더해서 넘긴다.
export function carryLoss(lossIn: number, income: number) {
  const lossUsed = Math.min(lossIn, Math.max(0, income));
  return { lossIn, lossUsed, lossOut: lossIn - lossUsed + Math.max(0, -income) };
}

// 지난 회계연도의 결손금·이익잉여금. getTaxOverview가 자기 자신을 부르면 반환 타입을 추론하지 못해 타입을 적어 둔다.
type CarriedOver = { lossOut: number; retainedIn: number; netIncome: number };
const previousCorporate = async (fy: number): Promise<CarriedOver> => (await getTaxOverview(fy)).corporate;

// 그날 거래 내역의 잔액: 그날이 든 반기의 기초 잔액 + 그 반기 거래(그날까지).
async function cashAt(date: string) {
  const period = await prisma.nutFinancePeriod.findFirst({
    where: { periodStart: { lte: utc(date) }, periodEnd: { gte: utc(date) } },
    select: { id: true, openingCash: true },
  });
  if (!period) return 0;
  const sum = await prisma.nutLedgerEntry.aggregate({
    where: { periodId: period.id, transactionDate: { lte: utc(date) } },
    _sum: { income: true, expense: true },
  });
  return toNumber(period.openingCash) + toNumber(sum._sum.income ?? 0n) - toNumber(sum._sum.expense ?? 0n);
}

export async function getTaxOverview(requestedFy?: number | null) {
  const bounds = await prisma.nutLedgerEntry.aggregate({ _min: { transactionDate: true }, _max: { transactionDate: true } });
  const today = new Date().toISOString().slice(0, 10);
  const first = Math.max(
    FIRST_FISCAL_YEAR,
    fiscalYearOf(bounds._min.transactionDate ? dateOnly(bounds._min.transactionDate) : today),
  );
  const last = Math.max(fiscalYearOf(bounds._max.transactionDate ? dateOnly(bounds._max.transactionDate) : today), fiscalYearOf(today));
  const fiscalYears = Array.from({ length: last - first + 1 }, (_, index) => last - index);
  // 기본은 지금 회계연도. 다만 지난 회계연도 법인세 신고·납부 기한 전까지는 지난 회계연도를 보여 준다
  // (그때 할 일은 지난해 신고다). 부가세·원천세 탭도 같은 회계연도를 쓴다.
  const current = fiscalYearOf(today);
  const fallback =
    fiscalYears.includes(current - 1) && today <= corporateDeadlines(current - 1).at(-2)!.date ? current - 1 : current;
  const fy = requestedFy && fiscalYears.includes(requestedFy) ? requestedFy : fallback;
  const range = fiscalYearRange(fy);

  // 부가세는 달력 기준 1기(1~6월)·2기(7~12월). 이 회계연도와 겹치는 기를 모두 보여준다.
  // 세금 계산 시작일 이전 기간은 빼고, 걸치는 기는 시작일부터만 센다.
  const startYear = fy - 1;
  const vatPeriods = [
    { key: `${startYear}-2`, start: `${startYear}-07-01`, end: `${startYear}-12-31` },
    { key: `${fy}-1`, start: `${fy}-01-01`, end: `${fy}-06-30` },
    { key: `${fy}-2`, start: `${fy}-07-01`, end: `${fy}-12-31` },
  ]
    .filter((period) => period.end >= TAX_START && period.end >= range.start && period.start <= range.end)
    .map((period) => ({ ...period, start: period.start < TAX_START ? TAX_START : period.start }));
  const earliest = vatPeriods[0]?.start ?? range.start;
  const latest = vatPeriods.at(-1)?.end ?? range.end;
  // 지난 회계연도에 들어온 선수금도 세야 하므로 지난 회계연도 시작일(12월 1일)부터 읽는다.
  const prevFyStart = `${fy - 2}-12-01`;
  // 항목 이름은 이은 예산 항목의 지금 이름으로 보여준다(이름을 바꿔도 따라간다).
  const entries = await withCurrentBucket(
    await prisma.nutLedgerEntry.findMany({
      where: { transactionDate: { gte: utc(earliest < prevFyStart ? earliest : prevFyStart), lte: utc(latest > range.end ? latest : range.end) } },
      orderBy: [{ transactionDate: "asc" }, { createdAt: "asc" }],
    }),
  );
  // 청구서로 들어온 지출은 법인카드인지 개인 카드인지, 영수증 Slack 스레드가 어딘지 안다(직접 적은 행은 모른다).
  const claims = await prisma.nutClaim.findMany({
    where: { ledgerEntryId: { in: entries.map((entry) => entry.id) } },
    select: { id: true, ledgerEntryId: true, payMethod: true, taxInvoice: true, slackLink: true, overseas: true },
  });
  const claimByLedger = new Map(claims.map((claim) => [claim.ledgerEntryId!, claim]));
  const deferredRows = await prisma.nutTaxInput.findMany({ where: { key: { startsWith: "deferred:" } }, select: { key: true } });
  const deferred = new Set(deferredRows.map((row) => row.key.slice("deferred:".length)));
  const counts = (entry: (typeof entries)[number], target: number, isDeferred: boolean) =>
    countsWithDeferral(dateOnly(entry.transactionDate), target, paidByCorp(claimByLedger.get(entry.id)), isDeferred);
  const inFy = entries.filter((entry) => counts(entry, fy, deferred.has(entry.id)));
  // 이 회계연도에 들어왔지만 선수금으로 다음 회계연도에 넘긴 거래. 계산엔 안 넣고 목록에서 되돌릴 수 있게 보여준다.
  const deferredOut = entries.filter((entry) => deferred.has(entry.id) && counts(entry, fy, false));
  // 증빙 확인용: 청구서 id(세금계산서 받음 토글)와 반기(거래 내역으로 가는 링크)도 같이 내려준다.
  const cardOf = (claim?: { id: string; payMethod: string; taxInvoice: boolean; slackLink: string | null; overseas: boolean | null }) =>
    claim
      ? {
          claimId: claim.id,
          payMethod: toPayMethod(claim.payMethod),
          taxInvoice: claim.taxInvoice,
          slackLink: claim.slackLink ?? undefined,
          overseas: claim.overseas ?? undefined,
        }
      : {};

  const sum = (rows: typeof entries, taxClass: string, field: "income" | "expense") =>
    rows.filter((row) => row.taxClass === taxClass).reduce((total, row) => total + toNumber(row[field]), 0);
  const totals = {
    taxableGains: sum(inFy, "taxable_gain", "income"),
    nonTaxableGains: sum(inFy, "non_taxable_gain", "income"),
    deductibleExpenses: sum(inFy, "tax_deductible_expense", "expense"),
    nonDeductibleExpenses: sum(inFy, "non_tax_deductible_expense", "expense"),
  };

  // 각 기의 직전 과세기간: 예정신고 대신 예정고지 대상인지(직전 공급가액 1.5억 미만) 판단에 쓴다.
  const previousPeriod = (key: string) => {
    const [year, half] = key.split("-").map(Number) as [number, number];
    return half === 1
      ? { key: `${year - 1}-2`, start: `${year - 1}-07-01`, end: `${year - 1}-12-31` }
      : { key: `${year}-1`, start: `${year}-01-01`, end: `${year}-06-30` };
  };
  const keys = [
    `fy:${fy}:business-paid`,
    `fy:${fy}:other-paid`,
    ...vatPeriods.flatMap((period) => [period.key, previousPeriod(period.key).key]).flatMap((key) => [`vat:${key}:input-tax`, `vat:${key}:vat-included`]),
  ];
  const stored = await inputs(keys);
  // 원천세 달별 지급액·반기별 납부 승인. 표가 작아서 한 번에 읽는다.
  const extraRows = await prisma.nutTaxInput.findMany({ where: { key: { startsWith: "wh:" } } });
  const extra = new Map(extraRows.map((row) => [row.key, row.value]));
  // 프로젝트 계약에서 낸 예상(발생 기준). 회계 기준 숫자 옆에 비교로 보여준다.
  const contracts = await allContractNumbers();

  const inputTaxRow = (row: (typeof entries)[number]) => {
    const claim = claimByLedger.get(row.id);
    return {
      expense: toNumber(row.expense),
      taxClass: row.taxClass,
      payMethod: claim ? toPayMethod(claim.payMethod) : undefined,
      taxInvoice: claim?.taxInvoice,
      detail: row.detail,
      bucket: row.bucket,
      overseas: claim?.overseas ?? row.overseas ?? undefined,
    };
  };
  const inFyIds = new Set(inFy.map((entry) => entry.id));
  const vatInFy = { output: 0, input: 0 };
  // 재무상태표용: 회계연도 말에 아직 안 낸 부가세(신고 기한이 회계연도 뒤인 기의 이 회계연도분).
  let vatOwed = 0;
  const periodRows = (period: { start: string; end: string }) =>
    entries.filter((entry) => {
      const date = dateOnly(entry.transactionDate);
      return date >= TAX_START && date >= period.start && date <= period.end;
    });
  const vatNumbers = (key: string, rows: typeof entries) => {
    const receipts = rows.filter((row) => row.type === "income" && isVatSale(row)).reduce((total, row) => total + toNumber(row.income), 0);
    const included = (stored.get(`vat:${key}:vat-included`) ?? 1) === 1;
    const supply = included ? Math.round(receipts / 1.1) : receipts;
    const outputTax = Math.round(supply * 0.1);
    // 직접 고친 값이 있으면 그걸, 없으면 지출에서 자동으로 계산한다.
    const auto = autoInputTax(rows.map(inputTaxRow));
    const manual = stored.get(`vat:${key}:input-tax`);
    return { receipts, included, supply, outputTax, auto, manual, inputTax: manual ?? auto.tax };
  };
  const vat = vatPeriods.map((period) => {
    const rows = periodRows(period);
    const { receipts, included, supply, outputTax, auto, manual, inputTax } = vatNumbers(period.key, rows);
    const schedule = vatSchedule(period.key);
    // 예정신고(부가가치세법 제48조): 법인은 원칙적으로 직접 신고하지만, 직전 과세기간 공급가액이 1.5억 미만이면
    // 예정고지(직전 납부세액의 50%를 고지서로 납부, 50만원 미만이면 고지 없음)로 대신한다.
    // 예정신고기간이 세금 계산 시작 전에 끝난 기는 예정 단계가 없다.
    const prev = previousPeriod(period.key);
    const prevNumbers = vatNumbers(prev.key, periodRows(prev));
    const prelim =
      schedule.prelimEnd < TAX_START
        ? null
        : {
            end: schedule.prelimEnd,
            due: schedule.prelimDue,
            prevSupply: prevNumbers.supply,
            notice: prevNumbers.supply < 150_000_000,
            noticeAmount: Math.max(0, Math.floor((prevNumbers.outputTax - prevNumbers.inputTax) / 2)),
          };
    const listed = (row: (typeof entries)[number]) => ({
      ...cardOf(claimByLedger.get(row.id)),
      id: row.id,
      periodId: row.periodId,
      date: dateOnly(row.transactionDate),
      detail: row.detail,
      bucket: row.bucket,
      amount: toNumber(row.income) || toNumber(row.expense),
    });
    // 법인세용: 이 기 중 이 회계연도에 들어가는 거래의 매출 부가세와 공제받는 매입세액.
    // 직접 고친 매입세액은 기 전체가 이 회계연도 안에 있을 때만 그대로 쓴다(걸치면 나눌 수 없어 자동 값).
    const whole = period.start >= range.start && period.end <= range.end;
    const excluded = vatToExclude(
      rows.filter((row) => inFyIds.has(row.id)).map((row) => ({ ...inputTaxRow(row), income: toNumber(row.income) })),
      included,
      whole ? manual : undefined,
    );
    vatInFy.output += excluded.output;
    vatInFy.input += excluded.input;
    if (schedule.due > range.end) vatOwed += excluded.output - excluded.input;
    return {
      ...period,
      due: schedule.due,
      prelim,
      // 매출(세금계산서 발급 확인용)과 매입세액 공제 대상 지출(내려받기용).
      salesRows: rows.filter((row) => row.type === "income" && isVatSale(row)).map(listed),
      inputRows: rows.filter((row) => inputTaxEligible(inputTaxRow(row))).map(listed),
      // 매입 증빙 확인용: 이 기의 손금 지출 전부(증빙이 없어 공제에서 빠진 것 포함).
      expenseRows: rows.filter((row) => row.taxClass === "tax_deductible_expense").map(listed),
      receipts,
      included,
      supply,
      outputTax,
      inputTax,
      inputTaxAuto: auto.tax,
      inputTaxSpend: auto.spend,
      inputTaxCount: auto.count,
      inputTaxManual: manual !== undefined,
      payable: outputTax - inputTax,
      // 계약의 청구 일정(공급시기)으로 본 이 기의 매출. 아직 안 들어온 돈까지 들어 있다.
      contracts: vatForecast(contracts.rows, period.start, period.end),
    };
  });

  // 법인세: 부가세는 법인의 수익·비용이 아니다. 과세 수익에서 매출 부가세를, 손금에서 공제받는 매입세액을 빼고
  // (공급가액 기준) 수익사업 소득을 낸다. 공제받지 못하는 매입세액은 비용에 그대로 남는다.
  // 이월결손금을 빼면 과세표준.
  const deferredSum = (rows: typeof entries) =>
    rows.filter((row) => row.taxClass === "taxable_gain").reduce((total, row) => total + toNumber(row.income), 0);
  const gains = totals.taxableGains - vatInFy.output;
  const expenses = totals.deductibleExpenses - vatInFy.input;
  const businessIncome = Math.max(0, gains - expenses);
  // 이월결손금: 지난 사업연도들에서 남은 결손금을 이번 소득에서 뺀다. 중소기업은 소득의 100%까지(법인세법 제13조①).
  // ponytail: 15년 공제 기한은 보지 않는다(첫 사업연도가 2026이라 2041년까지는 상관없다).
  const prev = fy > FIRST_FISCAL_YEAR ? await previousCorporate(fy - 1) : null;
  const { lossIn, lossUsed, lossOut } = carryLoss(prev?.lossOut ?? 0, gains - expenses);
  const taxBase = businessIncome - lossUsed;
  const corporate = corporateTax(taxBase, range.start);
  const corporateLocal = Math.floor(corporate.tax * 0.1 / 10) * 10;

  // 원천세는 지급한 달마다(회계연도와 상관없이 기한이 이번 달·다음 달인 달). 예전에 회계연도 합계로 적은 값(fy:<FY>:business-paid)은 달별로 다시 나눠 적도록 보여만 준다.
  const semiannual = extra.get("wh:semiannual") === 1;
  // 한국 시간 기준 오늘(달이 바뀌는 밤 9시~자정에 지난달로 보이지 않게).
  const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const window = withholdingWindow(todayKst, semiannual);
  // 사업소득 지급액은 회계 내역에서 계산한다(지급명세서용으로 위 달들이 걸친 해 전체).
  const firstYear = window.length ? window[0]!.slice(0, 4) : todayKst.slice(0, 4);
  const business = businessPayments(
    await payrollEntries(`${firstYear}-01-01`, `${todayKst.slice(0, 4)}-12-31`),
    contracts.rows,
    contracts.rules.withholdingRate,
  );
  const months = withholdingByMonth(extra, window, semiannual, business).map((row) => ({
    ...row,
    // 방학·사이드 계약의 용역비를 줄 달 기준 예상(사업소득). 실제 지급액(business.paid)은 회계 내역에서 계산한다.
    forecast: withholdingForecast(contracts.rows, row.month),
  }));
  const legacy = { business: stored.get(`fy:${fy}:business-paid`) ?? 0, other: stored.get(`fy:${fy}:other-paid`) ?? 0 };
  // 지급명세서는 지급한 해(1~12월) 단위다. 위 달들이 걸친 해마다 저장된 모든 달을 모은다.
  const statementYears = [...new Set(months.map((row) => Number(row.month.slice(0, 4))))].map((year) => {
    const paid = (kind: string) =>
      extraRows
        .filter((row) => row.key.startsWith(`wh:${year}-`) && row.key.endsWith(`:${kind}-paid`))
        .reduce((total, row) => total + row.value, 0);
    const businessPaid = [...business].filter(([month]) => month.startsWith(`${year}-`)).reduce((total, [, row]) => total + row.paid, 0);
    return { year, businessPaid, otherPaid: paid("other"), ...annualStatementDue(year) };
  });

  return {
    fiscalYear: fy,
    fiscalYears,
    range,
    taxStart: TAX_START,
    filingDue: corporateDeadlines(fy).at(-2)!.date,
    deadlines: corporateDeadlines(fy),
    totals,
    corporate: {
      // 과세 수익에 이미 반영된 선수금: 지난 회계연도에서 넘어온 것(+), 다음 회계연도로 넘긴 것(이미 빠짐).
      deferredIn: deferredSum(inFy.filter((entry) => deferred.has(entry.id))),
      deferredOut: deferredSum(deferredOut),
      outputVat: vatInFy.output,
      inputVat: vatInFy.input,
      businessIncome,
      lossIn,
      lossUsed,
      lossOut,
      taxBase,
      tax: corporate.tax,
      lines: corporate.lines,
      rates: corporate.rates,
      newRates: range.start >= "2026-01-01",
      local: corporateLocal,
      total: corporate.tax + corporateLocal,
      // 회계연도 말 통장 잔액(직접 입력, 없으면 null)과 그날 아직 안 낸 부가세. 표준재무상태표용.
      cashEnd: await cashAt(range.end),
      // 회계상 당기순손익(손금불산입 비용도 빼고, 법인세도 비용)과 지난해까지 쌓인 이익잉여금(결손이면 마이너스).
      netIncome: gains - expenses - totals.nonDeductibleExpenses - (corporate.tax + corporateLocal),
      retainedIn: prev ? prev.retainedIn + prev.netIncome : 0,
      vatOwed,
    },
    vat,
    withholding: {
      rate: contracts.rules.withholdingRate,
      semiannual,
      months,
      years: statementYears,
      legacy: legacy.business || legacy.other ? legacy : null,
    },
    entries: [...inFy, ...deferredOut].sort((a, b) => +a.transactionDate - +b.transactionDate).map((entry) => ({
      ...cardOf(claimByLedger.get(entry.id)),
      deferred: deferred.has(entry.id) ? (inFyIds.has(entry.id) ? ("in" as const) : ("out" as const)) : undefined,
      id: entry.id,
      periodId: entry.periodId,
      date: dateOnly(entry.transactionDate),
      type: entry.type,
      bucket: entry.bucket,
      detail: entry.detail,
      amount: toNumber(entry.income) || toNumber(entry.expense),
      taxClass: entry.taxClass,
      // 표준손익계산서 계정과, 매입세액 공제 대상인지(부가세 기간 안의 거래만).
      account: accountOf({ ...entry, overseas: claimByLedger.get(entry.id)?.overseas ?? entry.overseas }),
      vatEligible: dateOnly(entry.transactionDate) >= TAX_START && inputTaxEligible(inputTaxRow(entry)),
    })),
  };
}
