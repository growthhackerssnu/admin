import { describe, expect, it } from "vitest";
import {
  annualStatementDue,
  accountOf,
  carryLoss,
  autoInputTax,
  corporateDeadlines,
  corporateTax,
  countsForFiscalYear,
  countsWithDeferral,
  fiscalYearOf,
  fiscalYearRange,
  monthsBetween,
  nextBusinessDay,
  simpleStatementDue,
  TAX_INPUT_KEY,
  vatSchedule,
  vatToExclude,
  withholding,
  withholdingByMonth,
  withholdingWindow,
  withholdingDue,
} from "./taxRepository";

describe("NUT tax", () => {
  it("uses the Dec 1 – Nov 30 fiscal year, starting the first one on 2026-10-11", () => {
    expect(fiscalYearRange(2026)).toEqual({ start: "2026-10-11", end: "2026-11-30" });
    expect(fiscalYearRange(2027)).toEqual({ start: "2026-12-01", end: "2027-11-30" });
    expect(fiscalYearOf("2025-12-15")).toBe(2026);
    expect(fiscalYearOf("2026-11-30")).toBe(2026);
  });

  it("applies the new (2026+) rates because the first business year starts 2026-10-11", () => {
    expect(corporateTax(10_000_000, fiscalYearRange(2026).start).tax).toBe(1_000_000);
    expect(corporateTax(10_000_000, "2025-12-01").tax).toBe(900_000);
    expect(corporateTax(10_000_000, "2026-12-01").tax).toBe(1_000_000);
    // 2억 초과분은 다음 구간: 2억×10% + 1억×20%
    expect(corporateTax(300_000_000, "2026-12-01").tax).toBe(40_000_000);
    expect(corporateTax(0, "2026-12-01").tax).toBe(0);
  });

  it("counts biz card spending before 2026-10-11 but not personal spending", () => {
    expect(countsForFiscalYear("2026-10-10", 2026, true)).toBe(true);
    expect(countsForFiscalYear("2026-10-10", 2026, false)).toBe(false);
    expect(countsForFiscalYear("2026-10-11", 2026, false)).toBe(true);
    expect(countsForFiscalYear("2025-11-30", 2026, true)).toBe(false);
    expect(countsForFiscalYear("2026-12-01", 2026, true)).toBe(false);
  });

  it("moves deferred income (선수금) received in November to the next fiscal year", () => {
    expect(countsWithDeferral("2026-11-20", 2026, false, true)).toBe(false);
    expect(countsWithDeferral("2026-11-20", 2027, false, true)).toBe(true);
    expect(countsWithDeferral("2026-11-20", 2027, false, false)).toBe(false);
    expect(countsWithDeferral("2026-12-05", 2027, false, false)).toBe(true);
  });

  it("withholds 3.3% for business income, 2.2% from 2027", () => {
    const total = (rate: number) => { const r = withholding(1_000_000, rate); return r.national + r.local; };
    expect([total(3.3), total(2.2)]).toEqual([33_000, 22_000]);
    expect(withholdingByMonth(["2026-12", "2027-01"], false).map((row) => row.rate)).toEqual([3.3, 2.2]);
  });

  it("estimates input VAT as 10/110 of deductible spending; card-less claims need a tax invoice", () => {
    const result = autoInputTax([
      { expense: 11_000, taxClass: "tax_deductible_expense", payMethod: "biz_card" },
      { expense: 22_000, taxClass: "tax_deductible_expense", payMethod: "biz_transfer", taxInvoice: true },
      { expense: 33_000, taxClass: "tax_deductible_expense" },
      { expense: 55_000, taxClass: "tax_deductible_expense", payMethod: "personal_card" },
      { expense: 44_000, taxClass: "tax_deductible_expense", payMethod: "biz_transfer" },
      { expense: 77_000, taxClass: "tax_deductible_expense", payMethod: "personal_card", taxInvoice: true },
      { expense: 99_000, taxClass: "non_tax_deductible_expense", payMethod: "biz_card" },
      { expense: 6_600, taxClass: "tax_deductible_expense", payMethod: "biz_card", detail: "중공 택시 (5)" },
      { expense: 22_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "알럼나이 사업", detail: "커피챗 선물" },
      { expense: 33_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "Slack", detail: "슬랙" },
      { expense: 44_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "26-4Q 정규 프로젝트 기술 지원비", detail: "NNT 티로" },
      // LinkedIn Sales Navigator는 어떻게 적어도 해외다. 모두싸인 같은 국내 서비스는 들어간다.
      { expense: 110_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "수주 진행 비용", detail: "세일즈내비" },
      { expense: 110_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "수주 진행 비용", detail: "Sales Navigator 12월" },
      // 서비스 항목이 아니어도 해외로 고르면 빠진다
      { expense: 11_000, taxClass: "tax_deductible_expense", payMethod: "biz_card", bucket: "신년회", detail: "해외 배송 소품", overseas: true },
    ]);
    expect(result).toEqual({ spend: 187_000, count: 5, tax: 17_000 }); // 택시·접대비·해외 서비스는 빠지고 국내 티로는 들어간다
  });

  it("excludes output VAT from taxable gains and credited input VAT from expenses for corporate tax", () => {
    const rows = [
      { income: 1_100_000, expense: 0, taxClass: "taxable_gain" },
      { income: 500_000, expense: 0, taxClass: "non_taxable_gain" },
      { income: 0, expense: 110_000, taxClass: "tax_deductible_expense", payMethod: "biz_card" as const },
      // 공제 못 받는 매입세액(개인카드, 증빙 없음)은 비용에 그대로 남는다
      { income: 0, expense: 55_000, taxClass: "tax_deductible_expense", payMethod: "personal_card" as const },
    ];
    expect(vatToExclude(rows, true)).toEqual({ output: 100_000, input: 10_000 });
    // 입금액에 부가세가 없으면 매출 쪽은 뺄 게 없다
    expect(vatToExclude(rows, false).output).toBe(0);
    // 직접 고친 매입세액이 있으면 그걸 뺀다
    expect(vatToExclude(rows, true, 7_000).input).toBe(7_000);
  });

  it("moves deadlines that fall on weekends or fixed holidays to the next business day", () => {
    expect(nextBusinessDay("2027-01-25")).toBe("2027-01-25"); // 월요일
    expect(nextBusinessDay("2027-04-25")).toBe("2027-04-26"); // 일 → 월
    // 2027-02-28(일) → 3월 1일(삼일절) → 3월 2일
    expect(nextBusinessDay("2027-02-28")).toBe("2027-03-02");
  });

  it("schedules corporate tax by fiscal year end (Nov 30): Feb end, local Mar end, interim from the 2nd year", () => {
    expect(corporateDeadlines(2026).map((row) => row.date)).toEqual(["2027-03-02", "2027-03-31"]);
    expect(corporateDeadlines(2027).map((row) => [row.label, row.date])).toEqual([
      ["법인세 중간예납", "2027-08-02"],
      ["법인세 신고·납부", "2028-02-29"],
      ["지방소득세(법인분) 신고·납부", "2028-03-31"],
    ]);
  });

  it("schedules VAT preliminary/final filings 25 days after each period", () => {
    expect(vatSchedule("2027-1")).toEqual({ prelimEnd: "2027-03-31", prelimDue: "2027-04-26", due: "2027-07-26" });
    expect(vatSchedule("2026-2")).toEqual({ prelimEnd: "2026-09-30", prelimDue: "2026-10-26", due: "2027-01-25" });
  });

  it("dues withholding by the 10th of the next month, or Jul/Jan 10 when paid semiannually", () => {
    expect(withholdingDue("2026-11", false)).toBe("2026-12-10");
    expect(withholdingDue("2026-12", false)).toBe("2027-01-11"); // 1/10 일요일
    expect(withholdingDue("2027-03", true)).toBe("2027-07-12"); // 7/10 토요일
    expect(withholdingDue("2026-11", true)).toBe("2027-01-11");
    expect(simpleStatementDue("2026-11")).toBe("2026-12-31");
    expect(annualStatementDue(2026)).toEqual({ business: "2027-03-10" });
  });

  it("computes withholding per payment month from ledger payments", () => {
    expect(monthsBetween("2026-10-11", "2026-11-30")).toEqual(["2026-10", "2026-11"]);
    expect(monthsBetween("2026-12-01", "2027-11-30")).toHaveLength(12);
    // 사업소득은 회계 내역에서 계산한 사람별 지급액.
    const business = new Map([
      ["2026-11", { paid: 1_000_005, people: 2, lines: [{ name: "가", paid: 500_005, tax: 0 }, { name: "나", paid: 500_000, tax: 0 }] }],
    ]);
    const rows = withholdingByMonth(["2026-10", "2026-11"], false, business);
    expect(rows[0]!.business.national).toBe(0);
    // 원천세는 사람마다 10원 미만을 버리고 더한다: 15,000 + 15,000.
    expect(rows[1]).toMatchObject({ month: "2026-11", due: "2026-12-10", people: 2, business: { paid: 1_000_005, national: 30_000, local: 3_000 } });
  });

  it("원천세는 회계연도와 상관없이 기한이 이번 달·다음 달인 지급분만", () => {
    // 매달 신고: 지난달 지급분(이번 달 10일), 이번 달 지급분(다음 달 10일). 회계연도(12.1 시작)를 넘어도 같다.
    expect(withholdingWindow("2026-12-18", false)).toEqual(["2026-11", "2026-12"]);
    expect(withholdingWindow("2027-03-02", false)).toEqual(["2027-02", "2027-03"]);
    // 세금 계산 시작(2026-10-11) 전 달은 없다.
    expect(withholdingWindow("2026-10-20", false)).toEqual(["2026-10"]);
    // 반기별 납부: 다음 달 1.10에 낼 하반기 지급분.
    expect(withholdingWindow("2026-12-18", true)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(withholdingWindow("2027-05-03", true)).toEqual([]);
  });

  it("accepts only known tax input keys", () => {
    for (const key of ["vat:2026-2:input-tax", "wh:semiannual", "deferred:abc_1"])
      expect(TAX_INPUT_KEY.test(key), key).toBe(true);
    // 원천세 지급액은 회계 내역에서 계산하므로 더 적지 않는다.
    for (const key of ["wh:2026-11:business-paid", "wh:2026-11:other-paid", "fy:2026:business-paid", "vat:2026-3:input-tax", "fy:2026:corp:step:filed", "other"])
      expect(TAX_INPUT_KEY.test(key), key).toBe(false);
  });
});

describe("accountOf", () => {
  const exp = (bucket: string, detail: string) => accountOf({ type: "expense", taxClass: "tax_deductible_expense", bucket, detail })?.code;
  it("maps ledger rows to 표준손익계산서 codes", () => {
    expect(accountOf({ type: "income", taxClass: "taxable_gain", bucket: "프로젝트", detail: "NNT" })?.code).toBe("025");
    // 학회원 벌금은 영업외수익(위약금 등), 부가세 매출이 아니다
    expect(accountOf({ type: "income", taxClass: "taxable_gain", bucket: "26-4Q 벌금 총계", detail: "김OO" })?.code).toBe("172");
    expect(vatToExclude([{ income: 110_000, expense: 0, taxClass: "taxable_gain", bucket: "벌금", detail: "벌금" }], true).output).toBe(0);
    expect(accountOf({ type: "income", taxClass: "taxable_gain", bucket: "기타", detail: "입출금통장 이자" })?.code).toBe("131");
    expect(accountOf({ type: "income", taxClass: "non_taxable_gain", bucket: "기타", detail: "캐시백" })).toBeNull();
    expect(exp("26-4Q 정규 프로젝트 중간공유회", "중공 택시 (1)")).toBe("080");
    expect(exp("26-4Q 정규 프로젝트 중간공유회", "GH 중간발표 회식")).toBe("079");
    expect(exp("26-4Q 정규 프로젝트 팀 지원비", "NNT 회의실")).toBe("124");
    expect(exp("26-4Q 정규 프로젝트 기술 지원비", "모드하우스_기술지원비")).toBe("106");
    expect(exp("26-4Q 정규 프로젝트 기술 지원비", "NNT 티로")).toBe("105");
    expect(exp("수주 진행 비용", "대외협력팀 팀지원비(pwc)")).toBe("105");
    expect(exp("알럼나이 사업", "커피챗 선물")).toBe("085");
    // 청구서에서 고른 국내·해외가 내용 추정보다 앞선다.
    expect(accountOf({ type: "expense", taxClass: "tax_deductible_expense", bucket: "26-4Q 정규 프로젝트 기술 지원비", detail: "NNT 티로", overseas: true })?.code).toBe("106");
    expect(accountOf({ type: "expense", taxClass: "tax_deductible_expense", bucket: "Slack", detail: "슬랙", overseas: false })?.code).toBe("105");
    expect(accountOf({ type: "expense", taxClass: "tax_deductible_expense", bucket: "프로젝트", detail: "팀원 용역비", contractId: "c1" })?.code).toBe("220");
  });
});

describe("carryLoss", () => {
  it("deducts last year's loss from this year's income and carries the rest", () => {
    expect(carryLoss(0, -8_211_974)).toEqual({ lossIn: 0, lossUsed: 0, lossOut: 8_211_974 });
    expect(carryLoss(8_211_974, 9_319_161)).toEqual({ lossIn: 8_211_974, lossUsed: 8_211_974, lossOut: 0 });
    expect(carryLoss(8_211_974, 1_000_000)).toEqual({ lossIn: 8_211_974, lossUsed: 1_000_000, lossOut: 7_211_974 });
    expect(carryLoss(100, -50)).toEqual({ lossIn: 100, lossUsed: 0, lossOut: 150 });
  });
});
