import { prisma } from "@/lib/prisma";
import { toPayMethod, type PayMethod } from "./payMethod";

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
export function autoInputTax(
  rows: Array<{ expense: number; taxClass: string; payMethod?: PayMethod; taxInvoice?: boolean }>,
) {
  const eligible = rows.filter(
    (row) =>
      row.taxClass === "tax_deductible_expense" &&
      (row.payMethod === undefined || row.payMethod === "biz_card" || row.taxInvoice === true),
  );
  const spend = eligible.reduce((total, row) => total + row.expense, 0);
  return { spend, count: eligible.length, tax: Math.floor((spend * 10) / 110) };
}

// 법인세에서 뺄 부가세. 매출 부가세는 "입금액에 부가세 포함"인 기만 입금액의 1/11(공급가액과의 차이),
// 매입세액은 직접 고친 값이 있으면 그것, 없으면 autoInputTax와 같은 규칙.
export function vatToExclude(
  rows: Array<{ income: number; expense: number; taxClass: string; payMethod?: PayMethod; taxInvoice?: boolean }>,
  included: boolean,
  manualInputTax?: number,
) {
  const receipts = rows.filter((row) => row.taxClass === "taxable_gain").reduce((total, row) => total + row.income, 0);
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

export async function getTaxOverview(requestedFy?: number | null) {
  const bounds = await prisma.nutLedgerEntry.aggregate({ _min: { transactionDate: true }, _max: { transactionDate: true } });
  const today = new Date().toISOString().slice(0, 10);
  const first = Math.max(
    FIRST_FISCAL_YEAR,
    fiscalYearOf(bounds._min.transactionDate ? dateOnly(bounds._min.transactionDate) : today),
  );
  const last = Math.max(fiscalYearOf(bounds._max.transactionDate ? dateOnly(bounds._max.transactionDate) : today), fiscalYearOf(today));
  const fiscalYears = Array.from({ length: last - first + 1 }, (_, index) => last - index);
  const fy = requestedFy && fiscalYears.includes(requestedFy) ? requestedFy : fiscalYearOf(today);
  const range = fiscalYearRange(fy);

  // 부가세는 달력 기준 1기(1~6월)·2기(7~12월). 이 회계연도와 겹치는 기를 모두 보여준다.
  // 세금 계산 시작일 이전 기간은 빼고, 걸치는 기는 시작일부터만 센다.
  const startYear = fy - 1;
  const vatPeriods = [
    { key: `${startYear}-2`, start: `${startYear}-07-01`, end: `${startYear}-12-31`, due: `${startYear + 1}-01-25` },
    { key: `${fy}-1`, start: `${fy}-01-01`, end: `${fy}-06-30`, due: `${fy}-07-25` },
    { key: `${fy}-2`, start: `${fy}-07-01`, end: `${fy}-12-31`, due: `${fy + 1}-01-25` },
  ]
    .filter((period) => period.end >= TAX_START && period.end >= range.start && period.start <= range.end)
    .map((period) => ({ ...period, start: period.start < TAX_START ? TAX_START : period.start }));
  const earliest = vatPeriods[0]?.start ?? range.start;
  const latest = vatPeriods.at(-1)?.end ?? range.end;
  // 지난 회계연도에 들어온 선수금도 세야 하므로 지난 회계연도 시작일(12월 1일)부터 읽는다.
  const prevFyStart = `${fy - 2}-12-01`;
  const entries = await prisma.nutLedgerEntry.findMany({
    where: { transactionDate: { gte: utc(earliest < prevFyStart ? earliest : prevFyStart), lte: utc(latest > range.end ? latest : range.end) } },
    orderBy: [{ transactionDate: "asc" }, { createdAt: "asc" }],
  });
  // 청구서로 들어온 지출은 법인카드인지 개인 카드인지, 영수증 Slack 스레드가 어딘지 안다(직접 적은 행은 모른다).
  const claims = await prisma.nutClaim.findMany({
    where: { ledgerEntryId: { in: entries.map((entry) => entry.id) } },
    select: { ledgerEntryId: true, payMethod: true, taxInvoice: true, slackLink: true },
  });
  const claimByLedger = new Map(claims.map((claim) => [claim.ledgerEntryId!, claim]));
  const deferredRows = await prisma.nutTaxInput.findMany({ where: { key: { startsWith: "deferred:" } }, select: { key: true } });
  const deferred = new Set(deferredRows.map((row) => row.key.slice("deferred:".length)));
  const counts = (entry: (typeof entries)[number], target: number, isDeferred: boolean) =>
    countsWithDeferral(dateOnly(entry.transactionDate), target, paidByCorp(claimByLedger.get(entry.id)), isDeferred);
  const inFy = entries.filter((entry) => counts(entry, fy, deferred.has(entry.id)));
  // 이 회계연도에 들어왔지만 선수금으로 다음 회계연도에 넘긴 거래. 계산엔 안 넣고 목록에서 되돌릴 수 있게 보여준다.
  const deferredOut = entries.filter((entry) => deferred.has(entry.id) && counts(entry, fy, false));
  const cardOf = (claim?: { payMethod: string; taxInvoice: boolean; slackLink: string | null }) =>
    claim
      ? { payMethod: toPayMethod(claim.payMethod), taxInvoice: claim.taxInvoice, slackLink: claim.slackLink ?? undefined }
      : {};

  const sum = (rows: typeof entries, taxClass: string, field: "income" | "expense") =>
    rows.filter((row) => row.taxClass === taxClass).reduce((total, row) => total + toNumber(row[field]), 0);
  const totals = {
    taxableGains: sum(inFy, "taxable_gain", "income"),
    nonTaxableGains: sum(inFy, "non_taxable_gain", "income"),
    deductibleExpenses: sum(inFy, "tax_deductible_expense", "expense"),
    nonDeductibleExpenses: sum(inFy, "non_tax_deductible_expense", "expense"),
  };

  const keys = [
    `fy:${fy}:reserve-rate`,
    `fy:${fy}:business-paid`,
    `fy:${fy}:other-paid`,
    ...vatPeriods.flatMap((period) => [`vat:${period.key}:input-tax`, `vat:${period.key}:vat-included`]),
  ];
  const stored = await inputs(keys);

  const inputTaxRow = (row: (typeof entries)[number]) => {
    const claim = claimByLedger.get(row.id);
    return {
      expense: toNumber(row.expense),
      taxClass: row.taxClass,
      payMethod: claim ? toPayMethod(claim.payMethod) : undefined,
      taxInvoice: claim?.taxInvoice,
    };
  };
  const inFyIds = new Set(inFy.map((entry) => entry.id));
  const vatInFy = { output: 0, input: 0 };
  const vat = vatPeriods.map((period) => {
    const rows = entries.filter((entry) => {
      const date = dateOnly(entry.transactionDate);
      return date >= period.start && date <= period.end;
    });
    const receipts = sum(rows, "taxable_gain", "income");
    const included = (stored.get(`vat:${period.key}:vat-included`) ?? 1) === 1;
    const supply = included ? Math.round(receipts / 1.1) : receipts;
    const outputTax = Math.round(supply * 0.1);
    // 직접 고친 값이 있으면 그걸, 없으면 지출에서 자동으로 계산한다.
    const auto = autoInputTax(rows.map(inputTaxRow));
    const manual = stored.get(`vat:${period.key}:input-tax`);
    const inputTax = manual ?? auto.tax;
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
    return {
      ...period,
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
    };
  });

  // 법인세: 부가세는 법인의 수익·비용이 아니다. 과세 수익에서 매출 부가세를, 손금에서 공제받는 매입세액을 빼고
  // (공급가액 기준) 수익사업 소득을 낸다. 공제받지 못하는 매입세액은 비용에 그대로 남는다.
  // 고유목적사업준비금(비율)을 빼면 과세표준.
  const deferredSum = (rows: typeof entries) =>
    rows.filter((row) => row.taxClass === "taxable_gain").reduce((total, row) => total + toNumber(row.income), 0);
  const gains = totals.taxableGains - vatInFy.output;
  const expenses = totals.deductibleExpenses - vatInFy.input;
  const businessIncome = Math.max(0, gains - expenses);
  const reserveRate = stored.get(`fy:${fy}:reserve-rate`) ?? 0;
  const reserve = Math.floor((businessIncome * reserveRate) / 100);
  const taxBase = businessIncome - reserve;
  const corporate = corporateTax(taxBase, range.start);
  const corporateLocal = Math.floor(corporate.tax * 0.1 / 10) * 10;

  const withheld = withholding(stored.get(`fy:${fy}:business-paid`) ?? 0, stored.get(`fy:${fy}:other-paid`) ?? 0);

  return {
    fiscalYear: fy,
    fiscalYears,
    range,
    taxStart: TAX_START,
    filingDue: `${fy + 1}-02-${new Date(Date.UTC(fy + 1, 2, 0)).getUTCDate()}`,
    totals,
    corporate: {
      // 과세 수익에 이미 반영된 선수금: 지난 회계연도에서 넘어온 것(+), 다음 회계연도로 넘긴 것(이미 빠짐).
      deferredIn: deferredSum(inFy.filter((entry) => deferred.has(entry.id))),
      deferredOut: deferredSum(deferredOut),
      outputVat: vatInFy.output,
      inputVat: vatInFy.input,
      businessIncome,
      reserveRate,
      reserve,
      taxBase,
      tax: corporate.tax,
      lines: corporate.lines,
      rates: corporate.rates,
      newRates: range.start >= "2026-01-01",
      local: corporateLocal,
      total: corporate.tax + corporateLocal,
    },
    vat,
    withholding: withheld,
    entries: [...inFy, ...deferredOut].sort((a, b) => +a.transactionDate - +b.transactionDate).map((entry) => ({
      ...cardOf(claimByLedger.get(entry.id)),
      deferred: deferred.has(entry.id) ? (inFyIds.has(entry.id) ? ("in" as const) : ("out" as const)) : undefined,
      id: entry.id,
      date: dateOnly(entry.transactionDate),
      type: entry.type,
      bucket: entry.bucket,
      detail: entry.detail,
      amount: toNumber(entry.income) || toNumber(entry.expense),
      taxClass: entry.taxClass,
    })),
  };
}
