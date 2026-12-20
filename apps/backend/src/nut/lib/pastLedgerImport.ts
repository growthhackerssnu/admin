// 과거 '내부운영' 시트(18-2H … 26-1H)의 '회계' 탭을 NUT 회계 내역으로 옮기는 순수 함수들.
// 실행 스크립트: scripts/nut/importPastLedgers.ts. 여기에는 DB·네트워크 코드가 없다.
import { inflateRawSync } from "node:zlib";

// 이 가져오기로 만든 행 표시. 다시 돌릴 때 이 source + id 접두사인 행만 고치거나 지운다.
export const IMPORT_SOURCE = "Sheet import";
export const IMPORT_ID_PREFIX = "ledger-sheet-";

// ---------- xlsx 읽기 (Drive에서 내보낸 파일 → 탭 이름별 셀 문자열 2차원 배열) ----------
// 의존성을 늘리지 않으려고 zip 중앙 디렉터리와 시트 XML만 직접 읽는다.
// ponytail: 정규식 XML 파싱 — Google Sheets 내보내기 형식만 가정한다. 다른 xlsx를 읽어야 하면 라이브러리로.

function unzip(buf: Buffer) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("xlsx(zip) 형식이 아닙니다.");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    files.set(name, method === 8 ? inflateRawSync(raw) : raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// Excel은 제어 문자를 _x0008_처럼 적는다. 풀어서 제어 문자는 버린다.
const unescapeXml = (s: string) =>
  s
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
    e[0] === "#"
      ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[e.toLowerCase()]!,
  );
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => unescapeXml(m[1]!)).join("");

function colIndex(ref: string) {
  let n = 0;
  for (const ch of ref.match(/^[A-Z]+/)![0]) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export function readXlsx(buf: Buffer): Map<string, string[][]> {
  const files = unzip(buf);
  const read = (name: string) => files.get(name)?.toString("utf8") ?? "";
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!));
  const rels = new Map(
    [...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g)].map((m) => [
      m[0].match(/Id="([^"]+)"/)![1]!,
      m[0].match(/Target="([^"]+)"/)![1]!.replace(/^\/?(xl\/)?/, "xl/"),
    ]),
  );
  const sheets = new Map<string, string[][]>();
  for (const m of read("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)) {
    const name = unescapeXml(m[0].match(/name="([^"]*)"/)![1]!);
    const target = rels.get(m[0].match(/r:id="([^"]+)"/)![1]!);
    const rows: string[][] = [];
    for (const c of read(target ?? "").matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, row, attrs, body = ""] = c;
      const type = attrs!.match(/t="([^"]+)"/)?.[1];
      const v = body.match(/<v>([^<]*)<\/v>/)?.[1];
      const value = type === "inlineStr" ? texts(body) : v === undefined ? "" : type === "s" ? shared[Number(v)]! : unescapeXml(v);
      if (!value) continue;
      ((rows[Number(row) - 1] ??= [])[colIndex(col!)] = value);
    }
    sheets.set(name, Array.from(rows, (r) => Array.from(r ?? [], (x) => x ?? "")));
  }
  return sheets;
}

// ---------- 반기 ----------

export type PastPeriod = {
  id: string; // 2025-2h
  label: string;
  operatingCohort: number;
  start: string;
  end: string;
  fiscalYearLabel: string;
  fiscalYearStart: string;
  fiscalYearEnd: string;
};

// "25-2H GH 내부운영" → 2025-2h. 기수는 2026-2h = 19기에서 반기마다 하나씩 거꾸로 센다.
// 회계연도 표기는 2026-2h와 같은 규칙(FY = 반기 연도, 12월–11월)을 따른다. 세금 계산은 TAX_START 이후만 보므로 영향 없음.
export function periodFromSheetName(name: string): PastPeriod | null {
  const m = name.match(/^(\d{2})-([12])H\b/);
  if (!m) return null;
  const year = 2000 + Number(m[1]);
  const half = Number(m[2]);
  const operatingCohort = 19 + (year - 2026) * 2 + (half - 2);
  return {
    id: `${year}-${half}h`,
    // 새 반기(BudgetView NewPeriod)와 같은 이름 형식.
    label: `${year}-${half} · ${operatingCohort}기 운영팀 임기`,
    operatingCohort,
    start: half === 1 ? `${year}-01-01` : `${year}-07-01`,
    end: half === 1 ? `${year}-06-30` : `${year}-12-31`,
    fiscalYearLabel: `FY${year} · 12월–11월`,
    fiscalYearStart: `${year - 1}-12-01`,
    fiscalYearEnd: `${year}-11-30`,
  };
}

// ---------- '회계' 탭 파싱 ----------
// 시트 형식이 해마다 바뀌어서 머리글 이름으로 열을 찾는다.
//   18-2H·19-1H·20-1H: 날짜 | 내용 | 입금 | 출금 | 비고                       (분류 없음 → '미분류')
//   20-2H~22-1H:       날짜(빈칸) | 분류 | 내용 | 입금 | 출금 | 비고          (오른쪽에 '정리' 표)
//   22-2H~24-2H:       월 | 일 시 | 내 역 | (빈칸 또는 상세 내역) | 수 입 | 지 출 | 잔 액 | 비 고
//   25-1H~26-1H:       월 | 일시 | 내역 | 하위 내역 | 상세 내역 | 수입 | 지출 | 잔액 | 비고 | 선결제 후지급
// 비고(와 바로 옆 '선결제 후지급') 오른쪽은 요약·메모 표라 읽지 않는다.

export type ParsedRow = {
  row: number; // 시트 행 번호(1부터)
  date: string;
  type: "income" | "expense";
  bucket: string;
  detail: string;
  amount: number;
  claimant: string | null;
  note: string | null;
};

export type ParsedSheet = {
  rows: ParsedRow[];
  warnings: string[];
  // 시트의 마지막 잔액 칸(있으면). 파싱한 행의 수입-지출 합과 비교한다.
  sheetBalance: number | null;
};

const squash = (s: string | undefined) => (s ?? "").replace(/\s+/g, "");
const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

export function parseAmount(raw: string | undefined): number | null {
  const s = (raw ?? "").replace(/[,\s원₩]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

const ymd = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;

// 날짜 칸: 시리얼 숫자(1900 체계) 또는 "2022.01.14"·"2022-01-14"·"1/14"(연도 없음 → 반기로 추정).
export function parseDate(raw: string | undefined, period: Pick<PastPeriod, "start">): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) {
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000).toISOString().slice(0, 10);
  }
  let m = s.match(/^(\d{2,4})\s*[.,\-/]\s*(\d{1,2})\s*[.,\-/]\s*(\d{1,2})\.?$/);
  if (m) return ymd(m[1]!.length === 2 ? 2000 + Number(m[1]) : Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})\s*[./]\s*(\d{1,2})\.?$/);
  if (m) {
    const year = Number(period.start.slice(0, 4));
    const firstHalf = period.start.slice(5, 7) === "01";
    const month = Number(m[1]);
    // 1H 시트의 12월은 전년도, 2H 시트의 1~6월은 다음 해.
    const y = firstHalf && month >= 7 ? year - 1 : !firstHalf && month <= 6 ? year + 1 : year;
    return ymd(y, month, Number(m[2]));
  }
  return null;
}

type Columns = {
  date: number;
  bucket?: number;
  sub?: number;
  detail?: number;
  income: number;
  expense: number;
  balance?: number;
  note?: number;
  claimant?: number;
};

function findColumns(rows: string[][]): { header: number; cols: Columns } | null {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] ?? []).map(squash);
    const find = (re: RegExp, from = 0, to = cells.length) => {
      for (let i = from; i < to; i++) if (re.test(cells[i] ?? "")) return i;
      return undefined;
    };
    const income = find(/^\[?(입금|수입)/);
    const expense = find(/^\[?(출금|지출)/);
    if (income === undefined || expense === undefined) continue;
    const note = find(/^\[?비고/, Math.max(income, expense));
    let end = note ?? Math.max(income, expense);
    const claimant = note !== undefined && /^선결제/.test(cells[note + 1] ?? "") ? note + 1 : undefined;
    if (claimant !== undefined) end = claimant;
    const amountsAt = Math.min(income, expense);
    const bucket = find(/^\[?(분류|내역)\]?$/, 0, amountsAt);
    let detail = find(/^\[?(내용|상세내역)\]?$/, 0, end + 1);
    // 22-2H~23-1H: '내 역' 다음 빈 머리글 열이 상세 내역.
    if (detail === undefined && bucket !== undefined && bucket + 1 < amountsAt && !cells[bucket + 1]) detail = bucket + 1;
    return {
      header: r,
      cols: {
        date: find(/^\[?(날짜|일시)/, 0, end + 1) ?? 0,
        bucket,
        sub: find(/^하위내역$/, 0, end + 1),
        detail,
        income,
        expense,
        balance: find(/^잔액/, 0, end + 1),
        note,
        claimant,
      },
    };
  }
  return null;
}

// '선결제 후지급' 칸: 사람 이름이면 청구인, '직접결제'처럼 학회가 바로 낸 표시는 비운다.
const NOT_A_CLAIMANT = /^(직접\s*결제|법인\s*카드|학회\s*카드|-|x|X|o|O|없음)$/;

export function parseLedgerSheet(rows: string[][], period: Pick<PastPeriod, "start" | "end">): ParsedSheet {
  const found = findColumns(rows);
  if (!found) return { rows: [], warnings: ["'입금/수입'·'출금/지출' 머리글을 찾지 못했습니다."], sheetBalance: null };
  const { header, cols } = found;
  const warnings: string[] = [];
  const out: ParsedRow[] = [];
  let lastDate: string | null = null;
  let sheetBalance: number | null = null;
  // 기간 앞뒤 넉 달까지는 정상(잔금 인계·이월 결제). 그 밖이면 경고만.
  const shift = (d: string, months: number) => {
    const t = new Date(`${d}T00:00:00Z`);
    t.setUTCMonth(t.getUTCMonth() + months);
    return t.toISOString().slice(0, 10);
  };
  const lo = shift(period.start, -4);
  const hi = shift(period.end, 4);
  for (let r = header + 1; r < rows.length; r++) {
    const cells = rows[r] ?? [];
    const line = r + 1;
    const balance = cols.balance === undefined ? null : parseAmount(cells[cols.balance]);
    if (balance !== null) sheetBalance = balance;
    const incomeRaw = cells[cols.income];
    const expenseRaw = cells[cols.expense];
    let income = parseAmount(incomeRaw) ?? 0;
    let expense = parseAmount(expenseRaw) ?? 0;
    for (const raw of [incomeRaw, expenseRaw]) {
      if (raw && parseAmount(raw) === null) warnings.push(`${line}행: 금액 칸이 숫자가 아님(${clean(raw)}) → 0으로 봄`);
    }
    // 음수는 반대 방향 거래로 본다(환불을 출금 칸에 -로 적은 경우 등).
    if (income < 0) [income, expense] = [0, expense - income];
    if (expense < 0) [income, expense] = [income - expense, 0];
    if (!income && !expense) continue;
    const bucketText = cols.bucket === undefined ? "" : clean(cells[cols.bucket]);
    const detailText = [cols.sub, cols.detail]
      .map((c) => (c === undefined ? "" : clean(cells[c])))
      .filter(Boolean)
      .join(" · ");
    if (!bucketText && !detailText) {
      // 내역이 없는 금액 행은 소계·합계 줄이다. 18-2H·19-1H처럼 '잔액' 줄이 있으면 잔액 비교에 쓴다.
      if (/^(잔액|잔금)$/.test(squash(cells[cols.date]))) sheetBalance = income || expense;
      warnings.push(`${line}행: 내역 없는 금액(${income || -expense}) → 소계로 보고 건너뜀`);
      continue;
    }
    let date = parseDate(cells[cols.date], period);
    if (!date) {
      if (!lastDate) {
        warnings.push(`${line}행: 날짜 없음, 앞 행도 없음 → 건너뜀 (${detailText || bucketText})`);
        continue;
      }
      warnings.push(`${line}행: 날짜 없음(${clean(cells[cols.date]) || "빈칸"}) → 앞 행 날짜 ${lastDate} 사용`);
      date = lastDate;
    }
    if (date < lo || date > hi) warnings.push(`${line}행: 날짜 ${date}가 반기 범위를 많이 벗어남`);
    lastDate = date;
    let claimantText = cols.claimant === undefined ? "" : clean(cells[cols.claimant]);
    let noteText = cols.note === undefined ? "" : clean(cells[cols.note]);
    // 22-2H~24-2H는 비고에 '홍길동 선결제 후지급'·'… 선결제 후 이체'처럼 적었다 → 청구인으로 옮긴다.
    const prepaid = noteText.match(/^([가-힣]{2,4})\s*선(?:결제|지급)\s*후\s*(?:지급|결제|이체|송금)$/);
    if (prepaid && !claimantText) [claimantText, noteText] = [prepaid[1]!, ""];
    const base = {
      date,
      bucket: bucketText || "미분류",
      detail: detailText || bucketText,
      claimant: claimantText && !NOT_A_CLAIMANT.test(claimantText) ? claimantText : null,
      note: noteText || null,
    };
    // 한 행에 입금·출금이 같이 있으면 두 거래로 나눈다.
    if (income) out.push({ row: line, type: "income", amount: income, ...base });
    if (expense) out.push({ row: line, type: "expense", amount: expense, ...base });
    if (income && expense) warnings.push(`${line}행: 입금·출금이 함께 있어 두 거래로 나눔`);
  }
  return { rows: out, warnings, sheetBalance };
}

// ---------- DB 행 ----------

// 시트 id + 행 번호(+ 같은 행의 출금이면 -out)로 id를 정해서 다시 돌려도 중복이 생기지 않는다.
// 같은 날 거래는 시트 순서대로 보이도록 기록 시각을 그날 0시 + 행 번호(초)로 둔다(20261017 마이그레이션과 같은 방식).
export function toLedgerRecord(spreadsheetId: string, periodId: string, row: ParsedRow, splitRow: boolean) {
  const suffix = splitRow && row.type === "expense" ? "-out" : "";
  const amount = BigInt(row.amount);
  return {
    id: `${IMPORT_ID_PREFIX}${spreadsheetId}-${row.row}${suffix}`,
    periodId,
    transactionDate: new Date(`${row.date}T00:00:00Z`),
    month: Number(row.date.slice(5, 7)),
    type: row.type,
    bucket: row.bucket,
    detail: row.detail,
    income: row.type === "income" ? amount : 0n,
    expense: row.type === "expense" ? amount : 0n,
    balance: 0n,
    amount,
    // 청구인 이름. 가져오는 스크립트가 명단 ID(claimantId)로 바꾸고, 명단에 없으면 이름으로 남긴다.
    claimantName: row.claimant,
    note: row.note,
    source: IMPORT_SOURCE,
    // 과거 자료는 예산 항목과 이어지지 않아 기본값: 수입은 과세 수익, 지출은 손금(2026-2h 엑셀 가져오기와 같은 기본값).
    // 세금 계산은 TAX_START(2026-10-11) 이후 거래만 보므로 이 값은 세금에 영향이 없다.
    taxClass: row.type === "income" ? ("taxable_gain" as const) : ("tax_deductible_expense" as const),
    teamId: null,
    createdAt: new Date(Date.parse(`${row.date}T00:00:00Z`) + row.row * 1000),
  };
}
