// 세금 신고에 낼 서류의 초안(엑셀). 실제 서식의 칸 순서대로 채워서 홈택스에 옮겨 적거나 세무사에게 넘긴다.
// 거래처 사업자등록번호·주민등록번호처럼 NUT에 없는 칸은 비워 둔다.
import { payMethodLabel, taxClassLabel } from "./shared";
import type { PayMethod, TaxOverview, TaxRow } from "./types";

export type Cell = string | number | null;
export type Sheet = { name: string; rows: Cell[][] };

type VatPeriod = TaxOverview["vat"][number];
type WhMonth = TaxOverview["withholding"]["months"][number];

// ── 증빙 ──
// card = 법인카드 전표, invoice = 세금계산서·지출증빙 받음, missing = 개인카드·계좌이체인데 못 받음,
// unknown = 청구서 없이 직접 적은 거래(결제 수단·증빙을 모른다).
export type Evidence = "card" | "invoice" | "missing" | "unknown";
export const evidenceLabel: Record<Evidence, string> = {
  card: "카드 전표",
  invoice: "세금계산서·지출증빙",
  missing: "증빙 없음",
  unknown: "직접 기록 — 확인 필요",
};
export function evidenceOf(row: { payMethod?: PayMethod; taxInvoice?: boolean }): Evidence {
  if (!row.payMethod) return "unknown";
  if (row.payMethod === "biz_card") return "card";
  return row.taxInvoice ? "invoice" : "missing";
}
// '증빙 없음' 필터: 공제 증빙이 없거나 모르는 것, 개인카드인데 영수증 스레드가 없는 것.
export const needsEvidence = (row: { payMethod?: PayMethod; taxInvoice?: boolean; slackLink?: string }) =>
  ["missing", "unknown"].includes(evidenceOf(row)) || (row.payMethod === "personal_card" && !row.slackLink);

// 합계금액(부가세 포함)을 공급가액·세액으로 나눈다. 매입세액 자동 계산과 같은 10/110 내림.
export function splitVat(amount: number) {
  const tax = Math.floor((amount * 10) / 110);
  return { supply: amount - tax, tax };
}
// 매출은 '입금액에 부가세 포함' 설정을 따른다.
const salesSplit = (amount: number, included: boolean) => {
  const supply = included ? Math.round(amount / 1.1) : amount;
  return { supply, tax: Math.round(supply * 0.1) };
};
const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);

// ── 부가세 ──
// 일반과세자 부가가치세 신고서(부가가치세법 시행규칙 별지 제21호서식, 2026.3.20 개정)의 줄 번호를 따른다.
// 2026년 개정으로 매입 쪽 번호가 하나씩 밀렸다: 그 밖의 공제매입세액 (15), 합계 (16), 차감계 (18).
export function vatWorkbook(period: VatPeriod, label: string): Sheet[] {
  const sales = period.salesRows.map((row) => ({ row, ...salesSplit(row.amount, period.included) }));
  const byEvidence = (kind: Evidence) =>
    period.inputRows.filter((row) => evidenceOf(row) === kind).map((row) => ({ row, ...splitVat(row.amount) }));
  const invoices = byEvidence("invoice");
  const cards = byEvidence("card");
  const unknown = byEvidence("unknown");
  const missing = period.expenseRows.filter(needsEvidence);
  const total = (rows: Array<{ supply: number; tax: number }>) => [sum(rows, (r) => r.supply), sum(rows, (r) => r.tax)];
  const line = (label: string, rows: Array<{ supply: number; tax: number }>, note: string): Cell[] => {
    const [supply, tax] = total(rows);
    return [label, supply!, null, tax!, note];
  };
  const purchaseRow = ({ row, supply, tax }: { row: TaxRow; supply: number; tax: number }, index: number): Cell[] => [
    index + 1,
    row.date,
    null,
    row.detail,
    1,
    supply,
    tax,
    row.amount,
    row.bucket,
  ];
  const purchaseHead = ["번호", "작성일자", "거래처 사업자등록번호", "상호(내용)", "매수", "공급가액", "세액", "합계금액", "예산 항목"];

  return [
    {
      name: "신고서 요약",
      rows: [
        [`${label} 부가가치세 확정신고 (${period.start} ~ ${period.end})`],
        ["신고서 줄", "금액(공급가액)", "세율", "세액", "비고"],
        ["(1) 과세 세금계산서 발급분", period.supply, "10/100", period.outputTax, "과세 수익 입금 기준. 홈택스 발급 목록과 맞추세요."],
        ["(9) 매출세액 합계 ㉮", period.supply, null, period.outputTax, null],
        line("(10) 세금계산서 수취분 일반매입", invoices, "개인카드·계좌이체 중 세금계산서 받은 건. 홈택스 매입 전자세금계산서 합계와 맞추세요."),
        line("(15) 그 밖의 공제매입세액 (신용카드매출전표등 수령명세서)", cards, "법인카드. 법인 명의 카드는 수령명세서에 합계만 적습니다."),
        line("   직접 기록(증빙 확인 필요)", unknown, "자동 계산에는 들어 있습니다. 증빙을 확인해 (10)·(15)로 옮기세요."),
        ["(18) 차감계 (공제 매입세액) ㉯", null, null, period.inputTax, period.inputTaxManual ? "직접 입력한 값" : "건별 합계와 몇 원 다를 수 있습니다(합계에서 한 번에 계산)."],
        ["㉰ 납부(환급)세액 (㉮ − ㉯)", null, null, period.payable, period.payable < 0 ? "환급" : "납부"],
        ["(23) 예정신고 미환급세액", null, null, null, "나의홈택스 > 나의세금신고 > 세금신고내역"],
        ["(24) 예정고지세액", null, null, null, "세금신고 > 신고도움 자료 조회 > 예정고지(부과) 세액조회"],
        ["(30) 차가감하여 납부할 세액", null, null, null, "= ㉰ − (23) − (24)"],
      ],
    },
    {
      name: "매출 세금계산서합계표",
      rows: [
        ["번호", "작성일자(공급시기)", "거래처 사업자등록번호", "상호(내용)", "매수", "공급가액", "세액", "입금액", "예산 항목"],
        ...sales.map(({ row, supply, tax }, index) => [index + 1, row.date, null, row.detail, 1, supply, tax, row.amount, row.bucket]),
        ["합계", null, null, null, sales.length, ...total(sales), period.receipts, null],
      ],
    },
    {
      name: "매입 세금계산서합계표",
      rows: [
        ["기한 안에 전송된 전자세금계산서는 합계만 적고 거래처별 명세는 생략합니다. 종이 세금계산서만 거래처별로 적으세요."],
        purchaseHead,         ...invoices.map(purchaseRow),
        ["합계", null, null, null, invoices.length, ...total(invoices), null, null],
      ],
    },
    {
      name: "신용카드 수령명세서",
      rows: [
        ["번호", "거래일자", "카드회원번호", "가맹점 사업자등록번호", "가맹점(내용)", "건수", "공급가액", "세액", "합계금액"],
        ...cards.map(({ row, supply, tax }, index) => [index + 1, row.date, null, null, row.detail, 1, supply, tax, row.amount]),
        ["합계", null, null, null, null, cards.length, ...total(cards), null],
      ],
    },
    {
      name: "증빙 확인 필요",
      rows: [
        ["날짜", "내용", "예산 항목", "금액", "결제 수단", "증빙", "영수증 스레드"],
        ...missing.map((row) => [
          row.date,
          row.detail,
          row.bucket,
          row.amount,
          row.payMethod ? payMethodLabel[row.payMethod] : "직접 기록",
          evidenceLabel[evidenceOf(row)],
          row.slackLink ?? null,
        ]),
      ],
    },
    ...(period.contracts.lines.length
      ? [
          {
            name: "프로젝트 청구 일정(참고)",
            rows: [
              ["청구일(공급시기)", "프로젝트", "공급가액", "세액"],
              ...period.contracts.lines.map((line) => [line.date, line.name, line.supply, line.vat]),
              ["합계", null, period.contracts.supply, period.contracts.outputTax],
            ],
          },
        ]
      : []),
  ];
}

// ── 원천세 ──
// 원천징수이행상황신고서(소득세법 시행규칙 별지 제21호서식, 2026.5.22 개정)의 소득 코드.
// 강연·심사·자문 같은 인적용역 기타소득은 2024년 지급분부터 A59(그 외 기타소득 A42가 아니다).
export const WH_CODES = { business: "A25", businessTotal: "A30", other: "A59", otherTotal: "A40", total: "A99" };

// 합계 원천징수율(지방소득세 포함, %)로 소득세·지방소득세를 낸다. 10원 미만 버림(백엔드와 같게).
export function withheld(paid: number, ratePercent: number) {
  const national = Math.floor((paid * ratePercent) / 110 / 10) * 10;
  return { national, local: Math.floor((national * 0.1) / 10) * 10 };
}

export function withholdingWorkbook(row: WhMonth, ratePercent: number, semiannual: boolean): Sheet[] {
  const [year, month] = row.month.split("-");
  const b = row.business;
  const o = row.other;
  // 간이지급명세서 줄: 계약별 용역비 + 계약으로 설명되지 않는 나머지 지급액.
  const contractPaid = sum(row.forecast.lines, (line) => line.paid);
  const lines = [
    ...row.forecast.lines.map((line) => ({ paid: line.paid, memo: `프로젝트 '${line.name}' 용역비 — 받는 사람별로 나눠 적으세요` })),
    ...(b.paid > contractPaid ? [{ paid: b.paid - contractPaid, memo: "직접 적은 사업소득 지급액" }] : []),
  ];
  return [
    {
      name: "이행상황신고서",
      rows: [
        [`원천징수이행상황신고서 (${semiannual ? "반기" : "매월"})`],
        ["귀속연월", row.month, "지급연월", row.month, "신고 기한", row.due],
        [],
        ["소득 구분", "코드", "④ 인원", "⑤ 총지급액", "⑥ 소득세 등", "지방소득세(위택스)"],
        ["사업소득 매월징수", WH_CODES.business, null, b.paid, b.national, b.local],
        ["사업소득 가감계", WH_CODES.businessTotal, null, b.paid, b.national, b.local],
        ["기타소득 인적용역", WH_CODES.other, null, o.paid, o.national, o.local],
        ["기타소득 가감계", WH_CODES.otherTotal, null, o.paid, o.national, o.local],
        ["총합계", WH_CODES.total, null, b.paid + o.paid, b.national + o.national, b.local + o.local],
        [],
        ["인원은 받은 사람 수(한 사람은 한 번)를 적으세요. 프로젝트 금액 예상만 있고 실제 지급액을 안 적었으면 0으로 나옵니다."],
        ["지방소득세는 홈택스와 별도로 위택스 > 신고하기 > 지방소득세 > 특별징수에서 신고·납부합니다."],
      ],
    },
    {
      name: "간이지급명세서(사업소득)",
      rows: [
        // 별지 제24호의4서식(2) 소득자 칸 순서(⑧~⑰).
        ["⑧ 귀속연도", "⑨ 귀속월", "⑩ 업종코드", "⑪ 성명", "⑫ 주민등록번호", "⑬ 외국인 여부", "⑭ 지급액", "⑮ 세율(%)", "⑯ 소득세", "⑰ 지방소득세", "메모"],
        ...lines.map((line) => {
          const tax = withheld(line.paid, ratePercent);
          return [year!, Number(month), "940909", null, null, "내국인", line.paid, Math.round((ratePercent / 1.1) * 10) / 10, tax.national, tax.local, line.memo];
        }),
        [],
        ["업종코드: 940909 기타인적용역은 맞는 코드가 없을 때만 씁니다. 940926 소프트웨어 프리랜서, 940600 자문·고문, 940903 학원강사(강사), 940100 저술가, 940200 화가관련(삽화 등) 중 맞는 것으로 바꾸세요."],
      ],
    },
    ...(o.paid > 0
      ? [
          {
            name: "기타소득",
            rows: [
              ["귀속연도", "지급월", "성명", "주민등록번호", "지급액", "필요경비(60%)", "소득금액", "세율(%)", "소득세", "지방소득세"],
              [year!, Number(month), null, null, o.paid, Math.round(o.paid * 0.6), o.paid - Math.round(o.paid * 0.6), 20, o.national, o.local],
            ],
          },
        ]
      : []),
  ];
}

// ── 표준손익계산서 (홈택스 화면의 코드별 금액) ──
// 부가세를 뺀 금액. 공제받는 매입세액(corporate.inputVat)은 공제 대상 지출에 금액 비율로 나누고,
// 반올림 차이는 마지막 계정에 붙여 합계를 맞춘다.
export type StatementLine = { section: string; code: string; name: string; amount: number };
export function incomeStatement(tax: TaxOverview) {
  const c = tax.corporate;
  const rows = tax.entries.filter((entry) => entry.deferred !== "out" && entry.account);
  const eligibleSpend = rows.filter((row) => row.type === "expense" && row.vatEligible).reduce((t, row) => t + row.amount, 0);
  const byCode = new Map<string, { name: string; gross: number; eligible: number; type: string }>();
  for (const row of rows) {
    const line = byCode.get(row.account!.code) ?? { name: row.account!.name, gross: 0, eligible: 0, type: row.type };
    line.gross += row.amount;
    if (row.type === "expense" && row.vatEligible) line.eligible += row.amount;
    byCode.set(row.account!.code, line);
  }
  const ordered = [...byCode].sort(([a], [b]) => a.localeCompare(b));
  let allocated = 0;
  const lastEligible = ordered.filter(([, line]) => line.eligible > 0).at(-1)?.[0];
  const lines: StatementLine[] = ordered.map(([code, line]) => {
    let vat = 0;
    if (line.eligible > 0) {
      vat = code === lastEligible ? c.inputVat - allocated : Math.round((c.inputVat * line.eligible) / eligibleSpend);
      allocated += vat;
    }
    // 매출은 매출 부가세를 뺀다(매출 계정이 하나뿐이라 전부 그 줄에서).
    const amount = line.type === "income" ? line.gross - (code === "025" ? c.outputVat : 0) : line.gross - vat;
    const section = line.type === "income" ? (code === "131" ? "영업외수익" : "매출액") : "판매비와관리비";
    return { section, code, name: line.name, amount };
  });
  const total = (section: string) => lines.filter((line) => line.section === section).reduce((t, line) => t + line.amount, 0);
  const sales = total("매출액");
  const operating = sales - total("판매비와관리비");
  const beforeTax = operating + total("영업외수익");
  return { lines, sales, operating, beforeTax, corporateTax: c.total, netIncome: beforeTax - c.total };
}

// ── 표준재무상태표 (홈택스 법인세 신고 화면에 옮겨 적는 값) ──
// 사업연도 종료일(11월 30일) 기준. 신고하는 날 기준이 아니다. 0인 칸은 비워 두면 된다.
// code는 홈택스 화면에서 확인한 것만 적는다. 나머지는 같은 이름의 칸을 찾는다.
export type BalanceLine = { group: string; label: string; code?: string; amount: number; note: string };
export function balanceSheet(tax: TaxOverview) {
  const c = tax.corporate;
  // 원천세는 지급한 다음 달 10일에 내므로, 신고 기한이 회계연도 뒤인 달의 세금은 아직 안 냈다.
  const withheldOwed = tax.withholding.months
    .filter((row) => row.due > tax.range.end)
    .reduce((total, row) => total + row.business.national + row.business.local + row.other.national + row.other.local, 0);
  const { netIncome } = incomeStatement(tax);
  // 381 = 지난해까지 쌓인 이익잉여금(결손금) + 이번 당기순손익.
  const retained = c.retainedIn + netIncome;
  const lines: BalanceLine[] = [
    { group: "유동자산", label: "현금 및 현금성자산", code: "003", amount: c.cashEnd, note: `${tax.range.end} 거래 내역 잔액` },
    { group: "유동자산", label: "미수금", amount: Math.max(0, -c.vatOwed), note: "환급받을 부가세" },
    { group: "유동부채", label: "기타선수금", amount: c.deferredOut, note: "다음 회계연도로 넘긴 입금" },
    { group: "유동부채", label: "예수금", amount: withheldOwed, note: "떼어 두고 아직 안 낸 원천세(소득세·지방소득세)" },
    { group: "유동부채", label: "미지급세금", amount: Math.max(0, c.vatOwed), note: "아직 안 낸 부가세(이 회계연도분)" },
    { group: "유동부채", label: "미지급법인세", amount: c.total, note: "이번에 낼 법인세 + 지방소득세" },
  ];
  const sum = (suffix: string) => lines.filter((line) => line.group.endsWith(suffix)).reduce((t, line) => t + line.amount, 0);
  const assets = sum("자산");
  const liabilities = sum("부채");
  const equity = assets - liabilities;
  lines.push(
    { group: "자본", label: "법인 전환 전 이월액", amount: equity - retained, note: "자본잉여금 직접기재 칸(없으면 보통주자본금 335)" },
    {
      group: "자본",
      label: "미처분이익잉여금(미처리결손금)",
      code: "381",
      amount: retained,
      note: `지난해까지 ${c.retainedIn.toLocaleString("ko-KR")} + 이번 당기순손익 ${netIncome.toLocaleString("ko-KR")}${retained < 0 ? ", 마이너스로 적습니다" : ""}`,
    },
  );
  return { lines, netIncome, assets, liabilities, equity };
}

// ── 법인세 (세무사 전달용 패키지) ──
export function corporateWorkbook(tax: TaxOverview): Sheet[] {
  const c = tax.corporate;
  const bs = balanceSheet(tax);
  const is = incomeStatement(tax);
  return [
    {
      name: "손익",
      rows: [
        [`${tax.fiscalYear} 사업연도 표준손익계산서 (${tax.range.start} ~ ${tax.range.end}, 부가세 제외)`],
        ["구분", "홈택스 코드", "과목", "금액"],
        ...is.lines.map((line): Cell[] => [line.section, line.code, line.name, line.amount]),
        ["", "", "매출액 합계", is.sales],
        ["", "", "영업손익", is.operating],
        ["", "", "법인세비용차감전손익", is.beforeTax],
        ["", "", "법인세비용 (법인세 + 지방소득세)", is.corporateTax],
        ["", "", "당기순손익 (재무상태표 381과 같음)", is.netIncome],
        [],
        ["세금 계산", "", "소득 (결손이면 0)", c.businessIncome],
        ["", "", "− 이월결손금 공제", c.lossUsed],
        ["", "", "과세표준", c.taxBase],
        ["", "", "다음 해로 넘길 결손금", c.lossOut],
        ["", "", "법인세 산출세액", c.tax],
        ["", "", "지방소득세(법인분, 위택스에서 따로 신고)", c.local],
        ["", "", "비과세 수익 (이번 사업연도 아님, 손익에서 뺌)", tax.totals.nonTaxableGains],
      ],
    },
    {
      name: "재무상태표(작성용)",
      rows: [
        [`${tax.range.end} 기준 (사업연도 종료일)`],
        ["구분", "과목", "홈택스 코드", "금액", "비고"],
        ...bs.lines.map((line): Cell[] => [line.group, line.label, line.code ?? "", line.amount, line.note]),
        ["합계", "자산 총계", "228", bs.assets, ""],
        ["합계", "부채 총계", "", bs.liabilities, ""],
        ["합계", "자본 총계", "", bs.equity, "자산 − 부채"],
      ],
    },
    {
      name: "수익·비용 분류",
      rows: [
        ["날짜", "구분", "항목", "내용", "금액", "세금 분류", "결제 수단", "증빙", "선수금"],
        ...tax.entries.map((entry) => [
          entry.date,
          entry.type === "income" ? "수입" : "지출",
          entry.bucket,
          entry.detail,
          entry.amount,
          taxClassLabel[entry.taxClass],
          entry.payMethod ? payMethodLabel[entry.payMethod] : "",
          entry.type === "income" ? "" : evidenceLabel[evidenceOf(entry)],
          entry.deferred === "in" ? "지난 회계연도분" : entry.deferred === "out" ? "다음 회계연도로 넘김" : "",
        ]),
      ],
    },
    {
      name: "부가세 제외",
      rows: [
        ["과세기간", "기간", "매출세액", "공제 매입세액", "비고"],
        ...tax.vat.map((period) => [period.key, `${period.start} ~ ${period.end}`, period.outputTax, period.inputTax, "기 전체"]),
        ["이 사업연도에서 뺀 금액", null, c.outputVat, c.inputVat, "회계연도에 들어가는 거래분만"],
      ],
    },
    {
      name: "선수금",
      rows: [
        ["날짜", "내용", "금액", "구분"],
        ...tax.entries
          .filter((entry) => entry.deferred)
          .map((entry) => [entry.date, entry.detail, entry.amount, entry.deferred === "in" ? "지난 회계연도에 들어와 이번 수익" : "이번에 들어와 다음 회계연도 수익"]),
      ],
    },
    {
      name: "원천세",
      rows: [
        ["지급월", "사업소득 지급액", "소득세", "지방소득세", "기타소득 지급액", "소득세", "지방소득세", "신고 기한"],
        ...tax.withholding.months
          .filter((row) => row.business.paid + row.other.paid > 0)
          .map((row) => [row.month, row.business.paid, row.business.national, row.business.local, row.other.paid, row.other.national, row.other.local, row.due]),
      ],
    },
  ];
}

// ── xlsx ──
// 의존성 없이 만드는 최소 xlsx(무압축 zip + 시트 XML). 서식(굵게·색)은 없고 칸 너비만 맞춘다.
const encoder = new TextEncoder();
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(files: Array<{ name: string; data: Uint8Array }>) {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, file.data.length, true);
    local.setUint32(22, file.data.length, true);
    local.setUint16(26, name.length, true);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, file.data.length, true);
    dir.setUint32(24, file.data.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, file.data);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + file.data.length;
  }
  const dirSize = sum(central, (part) => part.length);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let at = 0;
  for (const part of [...parts, ...central, new Uint8Array(end.buffer)]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const escapeXml = (text: string) =>
  text.replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[ch]!)
    // XML에 못 넣는 제어 문자는 뺀다.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const column = (index: number): string =>
  (index >= 26 ? column(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
// 한글은 두 칸으로 센다.
const width = (cell: Cell) => [...String(cell ?? "")].reduce((w, ch) => w + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0);

function sheetXml(rows: Cell[][]) {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, i) =>
    // 제목 줄(칸 하나짜리)은 너비 계산에서 뺀다.
    Math.min(60, Math.max(8, ...rows.filter((row) => row.length > 1).map((row) => width(row[i] ?? null) + 2))),
  );
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => {
          const ref = `${column(c)}${r + 1}`;
          if (cell === null || cell === "") return "";
          if (typeof cell === "number") return `<c r="${ref}"><v>${cell}</v></c>`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${body}</sheetData></worksheet>`
  );
}

// 시트 이름: 31자 이하, []:*?/\ 금지, 겹치지 않게.
const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);

export function xlsx(sheets: Sheet[]) {
  const names = sheets.map((sheet) => escapeXml(sheetName(sheet.name)));
  const file = (name: string, text: string) => ({ name, data: encoder.encode(text) });
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
  return zip([
    file(
      "[Content_Types].xml",
      `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        sheets
          .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
          .join("") +
        `</Types>`,
    ),
    file(
      "_rels/.rels",
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    file(
      "xl/workbook.xml",
      `${xml}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        names.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
        `</sheets></workbook>`,
    ),
    file(
      "xl/_rels/workbook.xml.rels",
      `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        sheets
          .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
          .join("") +
        `</Relationships>`,
    ),
    ...sheets.map((sheet, i) => file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sheet.rows))),
  ]);
}
