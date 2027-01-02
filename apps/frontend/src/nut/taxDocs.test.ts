import { describe, expect, it } from "vitest";
import {
  balanceSheet,
  incomeStatement,
  corporateWorkbook,
  crc32,
  evidenceOf,
  needsEvidence,
  splitVat,
  vatWorkbook,
  withholdingWorkbook,
  xlsx,
} from "./taxDocs";
import type { TaxOverview, TaxRow } from "./types";

const row = (over: Partial<TaxRow>): TaxRow => ({
  id: "r",
  periodId: "p",
  date: "2026-10-20",
  detail: "내용",
  bucket: "항목",
  amount: 110_000,
  ...over,
});

const period = {
  key: "2026-2",
  start: "2026-10-11",
  end: "2026-12-31",
  due: "2027-01-25",
  prelim: null,
  salesRows: [row({ id: "s1", amount: 1_100_000, detail: "프로젝트 대금" })],
  inputRows: [
    row({ id: "c1", payMethod: "biz_card", amount: 22_000 }),
    row({ id: "i1", payMethod: "personal_card", taxInvoice: true, slackLink: "https://slack", amount: 55_000 }),
    row({ id: "u1", amount: 11_000 }),
  ],
  expenseRows: [
    row({ id: "c1", payMethod: "biz_card", amount: 22_000 }),
    row({ id: "i1", payMethod: "personal_card", taxInvoice: true, slackLink: "https://slack", amount: 55_000 }),
    row({ id: "u1", amount: 11_000 }),
    row({ id: "m1", payMethod: "biz_transfer", amount: 33_000 }),
  ],
  receipts: 1_100_000,
  included: true,
  supply: 1_000_000,
  outputTax: 100_000,
  inputTax: 8_000,
  inputTaxAuto: 8_000,
  inputTaxSpend: 88_000,
  inputTaxCount: 3,
  inputTaxManual: false,
  payable: 92_000,
  contracts: { supply: 0, outputTax: 0, lines: [] },
} satisfies TaxOverview["vat"][number];

const sheet = (sheets: ReturnType<typeof vatWorkbook>, name: string) => sheets.find((s) => s.name === name)!.rows;

describe("evidence", () => {
  it("classifies receipts and finds the missing ones", () => {
    expect(evidenceOf({ payMethod: "biz_card" })).toBe("card");
    expect(evidenceOf({ payMethod: "biz_transfer", taxInvoice: true })).toBe("invoice");
    expect(evidenceOf({ payMethod: "biz_transfer" })).toBe("missing");
    expect(evidenceOf({})).toBe("unknown");
    // 개인카드는 공제에 넣지 않으니 영수증 스레드만 있으면 챙길 게 없다.
    expect(evidenceOf({ payMethod: "personal_card", slackLink: "x" })).toBe("excluded");
    expect(needsEvidence({ payMethod: "personal_card", slackLink: "x" })).toBe(false);
    expect(evidenceOf({ payMethod: "personal_card" })).toBe("missing");
    // 세금계산서는 받았어도 개인카드 영수증 스레드가 없으면 챙겨야 한다.
    expect(needsEvidence({ payMethod: "personal_card", taxInvoice: true })).toBe(true);
    expect(needsEvidence({ payMethod: "personal_card", taxInvoice: true, slackLink: "x" })).toBe(false);
    expect(needsEvidence({ payMethod: "biz_card" })).toBe(false);
  });

  it("splits VAT-inclusive amounts 10/110", () => {
    expect(splitVat(110_000)).toEqual({ supply: 100_000, tax: 10_000 });
    expect(splitVat(55_555)).toEqual({ supply: 50_505, tax: 5_050 });
  });
});

describe("vat workbook", () => {
  const sheets = vatWorkbook(period, "2026년 2기");

  it("fills the summary lines from the period", () => {
    const summary = sheet(sheets, "신고서 요약");
    expect(summary.find((r) => String(r[0]).startsWith("(1)"))?.slice(1, 4)).toEqual([1_000_000, "10/100", 100_000]);
    expect(summary.find((r) => String(r[0]).startsWith("(10)"))?.[3]).toBe(5_000);
    expect(summary.find((r) => String(r[0]).startsWith("(15)"))?.[3]).toBe(2_000);
    expect(summary.find((r) => String(r[0]).startsWith("㉰"))?.[3]).toBe(92_000);
  });

  it("lists sales, invoices, cards and missing evidence separately", () => {
    expect(sheet(sheets, "매출 세금계산서합계표")[1]?.slice(5, 7)).toEqual([1_000_000, 100_000]);
    const invoices = sheet(sheets, "매입 세금계산서합계표");
    expect(invoices).toHaveLength(4); // 안내 + 머리글 + 1건 + 합계
    expect(invoices[2]?.slice(5, 7)).toEqual([50_000, 5_000]);
    expect(sheet(sheets, "신용카드 수령명세서")[1]?.slice(6, 8)).toEqual([20_000, 2_000]);
    expect(sheet(sheets, "증빙 확인 필요").slice(1).map((r) => r[3])).toEqual([11_000, 33_000]);
    expect(sheets.some((s) => s.name.startsWith("프로젝트 청구"))).toBe(false);
  });
});

describe("withholding workbook", () => {
  const month = {
    month: "2026-12",
    rate: 3.3,
    due: "2027-01-11",
    simpleDue: "2027-01-31",
    business: { paid: 10_000_000, national: 300_000, local: 30_000 },
    people: 2,
    lines: [
      { name: "가나다", project: "인포시즈 (26.4Q-S)", paid: 7_500_000, tax: 247_500 },
      { name: "라마바", paid: 2_500_000, tax: 82_500 },
    ],
    forecast: { paid: 0, tax: 0, names: [], lines: [] },
  };

  it("writes the A25 row with the head count and one statement line per person", () => {
    const sheets = withholdingWorkbook(month, false);
    const report = sheets[0]!.rows;
    expect(report.find((r) => r[1] === "A25")?.slice(2)).toEqual([2, 10_000_000, 300_000, 30_000]);
    expect(report.find((r) => r[1] === "A99")?.slice(3)).toEqual([10_000_000, 300_000, 30_000]);
    const lines = sheets[1]!.rows.slice(1).filter((r) => typeof r[6] === "number");
    expect(lines.map((r) => [r[3], r[6], r[7], r[8], r[9], r[10]])).toEqual([
      ["가나다", 7_500_000, 3, 225_000, 22_500, "인포시즈 (26.4Q-S) 용역비"],
      ["라마바", 2_500_000, 3, 75_000, 7_500, ""],
    ]);
    expect(sheets).toHaveLength(2); // 기타소득이 없으면 그 시트는 없다
  });
});

describe("corporate workbook", () => {
  it("builds the package sheets and skips income deferred to next year", () => {
    const tax = {
      fiscalYear: 2026,
      range: { start: "2026-10-11", end: "2026-11-30" },
      totals: { taxableGains: 1_100_000, nonTaxableGains: 0, deductibleExpenses: 220_000, nonDeductibleExpenses: 0 },
      corporate: {
        deferredIn: 0,
        deferredOut: 500_000,
        outputVat: 100_000,
        inputVat: 20_000,
        businessIncome: 800_000,
        lossIn: 0,
        lossUsed: 0,
        lossOut: 0,
        netIncome: 756_000,
        retainedIn: 0,
        cashEnd: 0,
        vatOwed: 0,
        taxBase: 400_000,
        tax: 40_000,
        lines: [{ from: 0, to: 400_000, rate: 0.1, tax: 40_000 }],
        rates: [0.1],
        newRates: true,
        local: 4_000,
        total: 44_000,
      },
      vat: [period],
      withholding: { semiannual: false, months: [], years: [] },
      entries: [
        { id: "a", periodId: "p", date: "2026-10-20", type: "income", bucket: "프로젝트", detail: "A", amount: 1_100_000, taxClass: "taxable_gain", account: { code: "025", name: "국내기타매출(용역매출)" }, vatEligible: false },
        { id: "b", periodId: "p", date: "2026-11-20", type: "income", bucket: "프로젝트", detail: "B", amount: 500_000, taxClass: "taxable_gain", deferred: "out", account: { code: "025", name: "국내기타매출(용역매출)" }, vatEligible: false },
        { id: "c", periodId: "p", date: "2026-11-01", type: "expense", bucket: "운영", detail: "C", amount: 220_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", account: { code: "079", name: "복리후생비" }, vatEligible: true },
      ],
    } as unknown as TaxOverview;
    const sheets = corporateWorkbook(tax);
    expect(sheets.map((s) => s.name)).toEqual([
      "손익",
      "재무상태표(작성용)",
      "수익·비용 분류",
      "부가세 제외",
      "선수금",
      "원천세",
    ]);
    const pl = sheets[0]!.rows;
    // 매출 1,100,000 − 매출 부가세 100,000, 복리후생비 220,000 − 공제 매입세액 20,000
    expect(pl.find((r) => r[1] === "025")?.[3]).toBe(1_000_000);
    expect(pl.find((r) => r[1] === "079")?.[3]).toBe(200_000);
    expect(pl.find((r) => String(r[2]).startsWith("당기순손익"))?.[3]).toBe(1_000_000 - 200_000 - 44_000);
    expect(sheets[4]!.rows).toHaveLength(2);
  });

  it("balances the FY-end sheet: unpaid withholding is a liability, 381 adds last year's retained earnings", () => {
    const wh = (national: number) => ({ paid: 0, national, local: national / 10 });
    const tax = {
      range: { start: "2026-12-01", end: "2027-11-30" },
      totals: { taxableGains: 0, nonTaxableGains: 4_482, deductibleExpenses: 1_100_000, nonDeductibleExpenses: 0 },
      entries: [
        { type: "expense", amount: 1_100_000, account: { code: "079", name: "복리후생비" }, vatEligible: true },
        { type: "income", amount: 4_482, account: null, vatEligible: false },
      ],
      corporate: { deferredOut: 500_000, total: 0, outputVat: 0, inputVat: 100_000, cashEnd: 2_000_000, vatOwed: -100_000, retainedIn: -300_000 },
      withholding: {
        months: [
          { month: "2027-10", due: "2027-11-10", business: wh(30_000) },
          { month: "2027-11", due: "2027-12-10", business: wh(20_000) },
        ],
      },
    } as unknown as TaxOverview;
    const bs = balanceSheet(tax);
    const line = (label: string) => bs.lines.find((l) => l.label === label)?.amount;
    expect(line("예수금")).toBe(22_000); // 10월분은 이미 냄
    expect(line("미수금")).toBe(100_000);
    expect(line("미처분이익잉여금(미처리결손금)")).toBe(-300_000 - 1_000_000);
    expect(bs.liabilities).toBe(522_000);
    expect(bs.equity).toBe(2_100_000 - 522_000);
    expect(line("법인 전환 전 이월액")! + line("미처분이익잉여금(미처리결손금)")!).toBe(bs.equity);
  });

  it("splits credited input VAT across accounts so the statement total matches", () => {
    const tax = {
      corporate: { inputVat: 10_001, outputVat: 0, total: 0 },
      entries: [
        { type: "expense", amount: 55_000, account: { code: "079", name: "복리후생비" }, vatEligible: true },
        { type: "expense", amount: 55_011, account: { code: "124", name: "회의비" }, vatEligible: true },
        { type: "expense", amount: 6_600, account: { code: "080", name: "여비교통비" }, vatEligible: false },
      ],
    } as unknown as TaxOverview;
    const is = incomeStatement(tax);
    expect(is.lines.map((l) => [l.code, l.amount])).toEqual([["079", 50_000], ["080", 6_600], ["124", 50_010]]);
    expect(is.netIncome).toBe(-(55_000 + 55_011 + 6_600 - 10_001));
  });
});

describe("xlsx", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes a zip with one worksheet per sheet and escaped text", () => {
    const bytes = xlsx([{ name: "요약", rows: [["a<b", 1], [null, "한글"]] }, { name: "x/y", rows: [] }]);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // 끝 22바이트가 중앙 디렉터리 끝 레코드이고 파일 수가 맞아야 한다(content types, rels, workbook, rels, 시트 2).
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(6);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("a&lt;b");
    expect(text).toContain("<v>1</v>");
    expect(text).toContain('name="x y"');
  });
});
