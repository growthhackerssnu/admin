import { describe, expect, it } from "vitest";
import { parseDate, parseLedgerSheet, periodFromSheetName, toLedgerRecord } from "./pastLedgerImport";

const p18 = periodFromSheetName("18-2H GH 내부운영")!;
const p25 = periodFromSheetName("25-1H GH 내부운영")!;

describe("periodFromSheetName", () => {
  it("시트 이름에서 반기 id·기간·기수를 만든다", () => {
    expect(p25).toMatchObject({ id: "2025-1h", start: "2025-01-01", end: "2025-06-30", operatingCohort: 16 });
    expect(periodFromSheetName("26-2H GH 내부운영")).toMatchObject({ id: "2026-2h", operatingCohort: 19, end: "2026-12-31" });
    expect(periodFromSheetName("Accounting")).toBeNull();
  });
});

describe("parseDate", () => {
  it("시리얼 숫자와 여러 텍스트 형식을 읽는다", () => {
    expect(parseDate("45668.0", p25)).toBe("2025-01-11");
    expect(parseDate("2022.01.14", p25)).toBe("2022-01-14");
    expect(parseDate("2023,12.16", p25)).toBe("2023-12-16");
    expect(parseDate("12/28", p25)).toBe("2024-12-28"); // 1H 시트의 12월은 전년도
    expect(parseDate("1/5", p18)).toBe("2019-01-05"); // 2H 시트의 1월은 다음 해
    expect(parseDate("[1월]", p25)).toBeNull();
  });
});

describe("parseLedgerSheet", () => {
  it("분류 없는 옛 형식: 월 표시·소계는 건너뛰고 '잔액' 줄로 시트 잔액을 잡는다", () => {
    const rows = [
      ["날짜", "내용", "입금", "출금", "비고", "", "이름", "회비"],
      ["1월"],
      ["43336", "지난 학기 잔액", "100000", "", "", "", "회원A", "38000"],
      ["43339", "포스터 인쇄", "", "30000", "메모"],
      ["", "이체(다과)", "", "5000"],
      ["소계", "", "100000", "35000"],
      ["잔액", "", "", "65000"],
    ];
    const r = parseLedgerSheet(rows, p18);
    expect(r.rows.map((x) => [x.row, x.date, x.type, x.bucket, x.detail, x.amount, x.note])).toEqual([
      [3, "2018-08-24", "income", "미분류", "지난 학기 잔액", 100000, null],
      [4, "2018-08-27", "expense", "미분류", "포스터 인쇄", 30000, "메모"],
      [5, "2018-08-27", "expense", "미분류", "이체(다과)", 5000, null],
    ]);
    expect(r.sheetBalance).toBe(65000);
    expect(r.warnings.some((w) => w.includes("5행: 날짜 없음"))).toBe(true);
  });

  it("빈 머리글 열을 상세 내역으로, 비고의 '이름 선결제 후지급'을 청구인으로 읽는다", () => {
    const rows = [
      [],
      ["", "2022-S/2 GH 회계"],
      [],
      [],
      ["", "월", "일 시", "내 역", "", "수 입 (원)", "지 출 (원)", "잔 액 (원)", "비 고", "", "메모 표"],
      ["", "6월", "2022.06.30", "22-1 잔금", "잔금 입금", "1000", "", "1000", "", "", "999999"],
      ["", "7월", "2022.07.01", "리크루팅", "엠티 장소", "", "300", "700", "김가나 선결제 후 이체"],
    ];
    const r = parseLedgerSheet(rows, p25);
    expect(r.rows).toEqual([
      { row: 6, date: "2022-06-30", type: "income", bucket: "22-1 잔금", detail: "잔금 입금", amount: 1000, claimant: null, note: null },
      { row: 7, date: "2022-07-01", type: "expense", bucket: "리크루팅", detail: "엠티 장소", amount: 300, claimant: "김가나", note: null },
    ]);
    expect(r.sheetBalance).toBe(700);
  });

  it("하위 내역을 상세에 붙이고, '직접결제'는 청구인이 아니며, 숫자 아닌 금액 칸은 0으로 본다", () => {
    const rows = [
      ["", "월", "일시", "내역", "하위 내역", "상세 내역", "수입 (원)", "지출 (원)", "잔액 (원)", "비고", "선결제 후지급"],
      ["", "1", "45668", "친목활동 지원비", "MT", "숙소비", "`", "70000", "#VALUE!", "", "직접결제"],
      ["", "1", "45669", "친목활동 지원비", "MT", "", "", "-2000", "", "환불", "회원C"],
      ["", "1", "45670", "기타", "", "", "500", "500", "", "", ""],
    ];
    const r = parseLedgerSheet(rows, p25);
    expect(r.rows.map((x) => [x.type, x.detail, x.amount, x.claimant])).toEqual([
      ["expense", "MT · 숙소비", 70000, null],
      ["income", "MT", 2000, "회원C"],
      ["income", "기타", 500, null],
      ["expense", "기타", 500, null],
    ]);
    expect(r.sheetBalance).toBeNull();
    expect(r.warnings).toHaveLength(2); // '`' 금액 칸, 입금·출금 동시
  });
});

describe("toLedgerRecord", () => {
  it("시트 id·행 번호로 결정적 id를 만들고 같은 행의 출금엔 -out을 붙인다", () => {
    const row = { row: 7, date: "2025-01-11", type: "expense" as const, bucket: "기타", detail: "x", amount: 500, claimant: null, note: null };
    const rec = toLedgerRecord("SHEET", "2025-1h", row, true);
    expect(rec).toMatchObject({ id: "ledger-sheet-SHEET-7-out", month: 1, expense: 500n, income: 0n, source: "Sheet import", taxClass: "tax_deductible_expense" });
    expect(rec.createdAt.toISOString()).toBe("2025-01-11T00:00:07.000Z");
    expect(toLedgerRecord("SHEET", "2025-1h", { ...row, type: "income" }, true).id).toBe("ledger-sheet-SHEET-7");
  });
});
