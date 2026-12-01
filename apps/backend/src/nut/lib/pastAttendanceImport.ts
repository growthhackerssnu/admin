// 과거 '내부운영' 시트(18-2H … 26-2H)의 출석 탭을 출석체크 기록(nut.attendance_records)으로 옮기는 순수 함수들.
// 실행 스크립트: scripts/nut/importPastAttendance.ts. 여기에는 DB·네트워크 코드가 없다.
//
// 탭 모양은 두 가지다.
//   표(대부분): 한 줄에 한 사람, 한 열에 한 세션 날짜, 칸에 '무단지각(5분)'·'사유결석' 같은 글.
//     18-2H·19-1H '출석'(이름 앞 열에 기수), 20-1H~24-2H '출결…'(첫 열이 이름, 머리 칸에 '7기'),
//     25-1H~26-1H '출결(…)'(B열이 이름, 기수 줄 '16기'가 사이사이에 있다). 20-2H '방학 플젝 출결'은
//     프로젝트마다 머리 줄이 따로 있다(머리 줄 첫 칸이 프로젝트 이름).
//     25-1H·25-2H는 무단지각을 숫자(지각한 분)만 적었다(시트 아래 '표기 방법').
//   목록(26-2H '출석체크(여름+에듀)'): 날짜 | 이름 | 지각 종류 | 지각량. RollCall·Arrivals 탭을 모은 것이라 그 둘은 읽지 않는다.
// 벌점·벌금은 저장하지 않는다(앱이 종류·사유·지각 분으로 계산한다). 지각 분 없이 '(<10m)'처럼 구간만 적힌 칸은
// 그 구간을 tier로 넣어서 '지각 시간 필요'로 남지 않게 한다.
// 쿼터별 초기화는 따로 만들지 않는다. 시트도 쿼터(겨울·학기)마다 탭을 새로 썼고, 앱도 쿼터마다 새로 센다.
import { createHash } from "node:crypto";
import { parseDate } from "./pastLedgerImport";
import type { AttendanceType, Excuse, RuleId } from "./attendance";

// 이 가져오기로 만든 행 표시. 다시 돌릴 때 이 source + id 접두사인 행만 본다.
export const ATTENDANCE_IMPORT_SOURCE = "시트 가져오기";
export const ATTENDANCE_ID_PREFIX = "att-sheet-";
// 2026-09-01(26-3Q 에듀세션 중)부터는 Slack 출석핑과 화면에서 앱이 직접 기록한다. 그 날짜 이후 시트 기록은 가져오지 않는다.
export const APP_OWNED_FROM = "2026-09-01";

export type SheetPeriod = { start: string; end: string };

export type Classified = {
  type: AttendanceType;
  excuse: Excuse;
  minutesLate: number | null;
  tier: RuleId | null;
};

export type SheetAttendance = Classified & {
  row: number; // 1부터(시트 행 번호)
  col: number; // 0부터
  date: string;
  name: string;
  project: string | null;
  raw: string;
};

// 탭 이름으로 출석 탭을 고른다. 벌점벌금(합계표)·RollCall·Arrivals(원자료)는 아니다.
export const isAttendanceTab = (name: string) => /^(출석|출결|방학 플젝 출결)/.test(name);

// 칸 하나를 종류·사유·지각 분으로. 출석('O'·'출'), 세션 없음('-'·휴회·연휴), 메모는 null.
export function classifyCell(raw: string): Classified | null {
  const s = raw.replace(/\s+/g, "");
  if (!s) return null;
  // 25-1H·25-2H 표기: 무단지각은 지각한 분만 적는다.
  if (/^\d+(\.0+)?$/.test(s)) return Number(s) > 0 ? { type: "late", excuse: "unexcused", minutesLate: Number(s), tier: null } : null;
  // 퀘스트: '지각제출'·'퀘스트 지각'은 앱에 따로 없어서 부분사유 미제출(벌금 5,000원, 시트와 같다)로 넣는다.
  if (s === "지각제출" || s === "퀘스트지각") return { type: "quest", excuse: "partial", minutesLate: null, tier: null };
  if (s === "미제출" || s === "퀘스트미제출") return { type: "quest", excuse: "unexcused", minutesLate: null, tier: null };

  const late = s.includes("지각") || /^\d+분/.test(s);
  const absent = !late && s.includes("결석");
  if (!late && !absent) return null;
  // '결석'·'지각'만 적힌 칸(18-2H·19-1H): 그때 기준은 지각 5,000원·결석 10,000원(무단은 두 배)이라
  // 결석은 부분사유(10,000원), 지각은 무단 중 가장 낮은 구간(5,000원)으로 맞춘다.
  const excuse: Excuse = s.includes("부분")
    ? "partial"
    : s.includes("무단")
      ? "unexcused"
      : /사유|인정/.test(s)
        ? "excused"
        : absent
          ? "partial"
          : "unexcused";
  if (absent) return { type: "absent", excuse, minutesLate: null, tier: null };

  const hours = s.match(/(\d+)시간/);
  const minutes = s.match(/(\d+)분/);
  const minutesLate = minutes ? Number(minutes[1]) + (hours ? Number(hours[1]) * 60 : 0) : hours ? Number(hours[1]) * 60 : null;
  let tier: RuleId | null = null;
  if (minutesLate == null && excuse === "unexcused")
    tier = /<10(m|분)/.test(s)
      ? "late-unexcused-under5"
      : />10|<50%/.test(s) || s.includes("무단")
        ? "late-unexcused-5to30"
        : "late-unexcused-under5";
  if (minutesLate == null && excuse === "partial") tier = "late-partial-under30";
  return { type: "late", excuse, minutesLate, tier };
}

const pad = (n: number) => String(n).padStart(2, "0");
const shiftMonths = (date: string, months: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

// 머리 칸의 날짜. 시리얼 숫자, '180918'(yymmdd), 글 속 어디든 '2021-01-07(목)'·'2026.5.9.(중간공유회)'.
export function headerDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{6}(\.0+)?$/.test(s)) return `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
  if (/^\d+(\.\d+)?$/.test(s)) return parseDate(s, { start: "2000-01-01" });
  const m = s.match(/(\d{4})\s*[.\-]\s*(\d{1,2})\s*[.\-]\s*(\d{1,2})/);
  return m ? `${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}` : null;
}

// 반기 앞 한 달 ~ 뒤 석 달(방학 프로젝트·에듀세션이 다음 쿼터로 넘어간다)을 벗어나면 연도 오타로 본다
// (예: 25-1H 시트의 '2024-04-07'). 연도만 반기 쪽으로 고쳐서 들어오면 쓰고, 아니면 버린다.
function fitDate(date: string, period: SheetPeriod): { date: string | null; fixed: boolean } {
  const from = shiftMonths(period.start, -1);
  const to = shiftMonths(period.end, 3);
  if (date >= from && date <= to) return { date, fixed: false };
  for (const year of [Number(period.start.slice(0, 4)), Number(period.end.slice(0, 4)) + 1]) {
    const candidate = `${year}${date.slice(4)}`;
    if (candidate >= from && candidate <= to) return { date: candidate, fixed: true };
  }
  return { date: null, fixed: false };
}

const isName = (s: string) => /^[가-힣A-Za-z]{2,10}$/.test(s.replace(/\s+/g, ""));
const DATE_ROW_MIN = 3;

// 표 모양 탭. 날짜가 3칸 이상인 줄을 머리 줄로 보고, 그 아래 줄을 다음 머리 줄이 나올 때까지 읽는다.
// 이름 열은 첫 날짜 열 바로 왼쪽. 머리가 빈 열은 병합된 칸이라 왼쪽 날짜를 이어 쓴다(마지막 날짜 오른쪽의 합계 열은 제외).
export function parseMatrixTab(rows: string[][], period: SheetPeriod) {
  const records: SheetAttendance[] = [];
  const warnings: string[] = [];
  const unknown = new Map<string, number>();
  let header: { nameCol: number; dates: Map<number, string>; project: string | null } | null = null;

  rows.forEach((cells, index) => {
    const parsed = cells.map((cell) => headerDate(cell ?? ""));
    const dateCols = parsed.flatMap((date, col) => (date ? [col] : []));
    if (dateCols.length >= DATE_ROW_MIN) {
      const dates = new Map<number, string>();
      let last: string | null = null;
      for (let col = dateCols[0]!; col <= dateCols.at(-1)!; col++) {
        if (parsed[col]) {
          const fit = fitDate(parsed[col]!, period);
          if (fit.fixed) warnings.push(`${index + 1}행 ${col + 1}열 머리 날짜 ${parsed[col]} → ${fit.date}(연도 오타로 봄)`);
          if (!fit.date) warnings.push(`${index + 1}행 ${col + 1}열 머리 날짜 ${parsed[col]}는 반기 밖이라 열을 건너뜀`);
          last = fit.date;
        } else if ((cells[col] ?? "").trim()) last = null; // 날짜가 아닌 글 머리(메모 열)는 읽지 않는다.
        if (last) dates.set(col, last);
      }
      const nameCol = dateCols[0]! - 1;
      const label = (cells[nameCol] ?? "").trim();
      header = { nameCol, dates, project: label && !/^\d+기$|^이름$/.test(label) ? label : null };
      return;
    }
    if (!header) return;
    const name = (cells[header.nameCol] ?? "").replace(/\s+/g, "");
    if (!isName(name) || /^\d+기$/.test(name)) return;
    for (const [col, date] of header.dates) {
      const raw = (cells[col] ?? "").trim();
      const classified = classifyCell(raw);
      if (classified) records.push({ row: index + 1, col, date, name, project: header.project, raw, ...classified });
      else if (raw && !/^(O|0|출|-|x|X)$/.test(raw)) unknown.set(raw, (unknown.get(raw) ?? 0) + 1);
    }
  });
  if (unknown.size)
    warnings.push(`출결로 읽지 않은 칸 ${[...unknown.values()].reduce((a, b) => a + b, 0)}개: ${[...unknown].map(([v, n]) => (n > 1 ? `${v}×${n}` : v)).join(", ")}`);
  return { records, warnings };
}

// 목록 모양 탭(26-2H): 날짜 | 이름 | 지각 종류 | 지각량. 결석으로 찍혔어도 지각량이 있으면 늦게 온 것(앱의 '지각했어용'과 같다).
export function parseListTab(rows: string[][], period: SheetPeriod) {
  const records: SheetAttendance[] = [];
  const warnings: string[] = [];
  rows.slice(1).forEach((cells, i) => {
    const [rawDate = "", rawName = "", kind = "", amount = ""] = cells.map((c) => (c ?? "").trim());
    if (!rawDate && !rawName) return;
    const parsedDate = headerDate(rawDate);
    const date = parsedDate ? fitDate(parsedDate, period).date : null;
    const classified = classifyCell(kind);
    const name = rawName.replace(/\s+/g, "");
    if (!date || !classified || !isName(name)) {
      warnings.push(`${i + 2}행 읽지 못함: ${[rawDate, rawName, kind, amount].join(" | ")}`);
      return;
    }
    const minutes = Number(amount);
    const record = { row: i + 2, col: 0, date, name, project: null, raw: [kind, amount].filter(Boolean).join(" "), ...classified };
    if (minutes > 0 && classified.type !== "quest") Object.assign(record, { type: "late", minutesLate: minutes, tier: null });
    records.push(record);
  });
  return { records, warnings };
}

export const isListTab = (rows: string[][]) => (rows[0]?.[0] ?? "").trim() === "날짜" && (rows[0]?.[1] ?? "").trim() === "이름";

// 같은 시트·탭·칸이면 같은 id(다시 돌려도 한 번만 들어간다).
export function attendanceId(sheet: string, tab: string, record: Pick<SheetAttendance, "row" | "col">) {
  const tabKey = createHash("sha1").update(tab).digest("hex").slice(0, 8);
  return `${ATTENDANCE_ID_PREFIX}${sheet.toLowerCase()}-${tabKey}-r${record.row}c${record.col}`;
}

export function toAttendanceRow(sheet: string, tab: string, record: SheetAttendance) {
  return {
    id: attendanceId(sheet, tab, record),
    date: new Date(`${record.date}T00:00:00Z`),
    name: record.name,
    email: null,
    project: record.project,
    type: record.type,
    excuse: record.excuse,
    minutesLate: record.type === "late" ? record.minutesLate : null,
    tier: record.tier,
    note: `${sheet} ${tab}: ${record.raw}`,
    source: ATTENDANCE_IMPORT_SOURCE,
  };
}
