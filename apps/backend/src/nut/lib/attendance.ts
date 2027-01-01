import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { prisma } from "@/lib/prisma";
import { directoryPeople, resolvePerson } from "./people";
import { getPeopleList } from "@/hr/lib/peopleCache";

// 출석체크. 예전 내부운영 시트의 '출석체크'·'벌점벌금' 탭을 옮겼다.
// 보기는 NUT 회원 전원, 고치기는 회장단(회장·부회장)·총무·admin만.
export function canEditAttendance(member: MemberWithOpsRoles) {
  return member.role === "admin" || hasOpsRole(member, "president", "vice_president", "treasurer");
}

// 출석체크 API 권한(withApiHandler의 access): GET은 전원, 쓰기는 위 사람들만.
// 새 쿼터 시작(지금 쿼터를 끝내고 다음 쿼터를 연다)은 총무·부회장·admin만.
export function canStartQuarter(member: MemberWithOpsRoles) {
  return member.role === "admin" || hasOpsRole(member, "vice_president", "treasurer");
}

export const attendanceAccess = {
  allow: (member: MemberWithOpsRoles, method: string) => method === "GET" || canEditAttendance(member),
  message: "출석체크 수정은 회장단·총무·관리자만 할 수 있습니다.",
};

export type AttendanceType = "late" | "absent" | "quest";
export type Excuse = "excused" | "partial" | "unexcused";
// tier: 회장단이 직접 고른 지각 구간(규칙 id). 없으면 지각 분 ÷ 세션 길이로 자동으로 정한다.
type Classifiable = { type: AttendanceType; excuse: Excuse; minutesLate: number | null; tier?: string | null };

// 벌점벌금 탭의 열. 점수·금액은 반기마다 출석체크 탭에서 바꿀 수 있고, 안 바꾼 값은 시트의 기본값을 쓴다.
// 사유(전부 인정)는 언제나 벌점이 없다.
export const RULES = [
  { id: "late-partial-under30", label: "부분사유지각(<30%)", points: 1, fine: 0 },
  { id: "late-partial-over30", label: "부분사유지각(>30%)", points: 3, fine: 10000 },
  { id: "late-unexcused-under5", label: "무단지각(<5%)", points: 1, fine: 5000 },
  { id: "late-unexcused-5to30", label: "무단지각(5~30%)", points: 2, fine: 10000 },
  { id: "late-unexcused-over30", label: "무단지각(>30%)", points: 5, fine: 20000 },
  { id: "absent-partial", label: "부분사유결석", points: 3, fine: 10000 },
  { id: "absent-unexcused", label: "무단결석", points: 5, fine: 20000 },
  { id: "quest-partial", label: "퀘스트미제출(부분사유)", points: 1, fine: 5000 },
  { id: "quest-unexcused", label: "퀘스트미제출(무단)", points: 2, fine: 10000 },
] as const;
export type RuleId = (typeof RULES)[number]["id"];
export type AttendanceRules = { sessionMinutes: number; rates: Record<RuleId, { points: number; fine: number }> };

// 지각 비율(지각 분 ÷ 세션 길이)의 기준. 시트 기록(9분 = 5% 경계)에서 3시간으로 맞췄다.
export const DEFAULT_RULES: AttendanceRules = {
  sessionMinutes: 180,
  rates: Object.fromEntries(RULES.map(({ id, points, fine }) => [id, { points, fine }])) as AttendanceRules["rates"],
};

function ruleFor({ type, excuse, minutesLate }: Classifiable, sessionMinutes: number): RuleId {
  if (type !== "late") return `${type}-${excuse as "partial" | "unexcused"}`;
  const ratio = minutesLate! / sessionMinutes;
  if (excuse === "partial") return ratio <= 0.3 ? "late-partial-under30" : "late-partial-over30";
  return ratio < 0.05 ? "late-unexcused-under5" : ratio <= 0.3 ? "late-unexcused-5to30" : "late-unexcused-over30";
}

export function penalty(record: Classifiable, rules: AttendanceRules = DEFAULT_RULES) {
  const { type, excuse, minutesLate, tier } = record;
  if (excuse === "excused") return { label: type === "absent" ? "사유결석" : type === "quest" ? "퀘스트미제출(사유)" : "사유지각", points: 0, fine: 0 };
  // 직접 고른 구간은 지금 종류·사유에 맞을 때만 쓴다(사유를 바꾸면 다시 자동).
  const manual = type === "late" && tier?.startsWith(`late-${excuse}-`) ? RULES.find((rule) => rule.id === tier) : undefined;
  if (manual) return { label: manual.label, ...rules.rates[manual.id], tier: manual.id, manual: true };
  // 지각 시간을 아직 모르면 벌점을 매기지 않고 화면에서 입력하라고 알린다.
  if (type === "late" && minutesLate == null)
    return { label: excuse === "partial" ? "부분사유지각" : "무단지각", points: 0, fine: 0, needsMinutes: true };
  const id = ruleFor(record, rules.sessionMinutes);
  return { label: RULES.find((rule) => rule.id === id)!.label, ...rules.rates[id], tier: id };
}

// 반기 설정: key는 '<규칙 id>.points'·'<규칙 id>.fine'·'session-minutes'. 없는 값은 기본값.
export async function getRules(periodId: string): Promise<AttendanceRules> {
  const rows = await prisma.nutAttendanceSetting.findMany({ where: { periodId } });
  const value = new Map(rows.map((row) => [row.key, row.value]));
  return {
    sessionMinutes: value.get("session-minutes") ?? DEFAULT_RULES.sessionMinutes,
    rates: Object.fromEntries(
      RULES.map(({ id, points, fine }) => [id, { points: value.get(`${id}.points`) ?? points, fine: value.get(`${id}.fine`) ?? fine }]),
    ) as AttendanceRules["rates"],
  };
}

export const SETTING_KEYS = ["session-minutes", ...RULES.flatMap(({ id }) => [`${id}.points`, `${id}.fine`])];

export async function saveRule(periodId: string, key: string, value: number) {
  await prisma.nutAttendanceSetting.upsert({
    where: { periodId_key: { periodId, key } },
    update: { value },
    create: { periodId, key, value },
  });
}

const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

// ---------- 쿼터 ----------
// 출석체크 벌점·벌금은 쿼터마다 새로 시작한다. 쿼터는 그핵 분기(프로젝트·백서와 같은 "26-4Q" 표기)이고
// 기록에 쿼터를 따로 저장하지 않고 날짜로 묶는다.
// 벌금 기간은 달력과 다르다: 방학 쿼터(1Q 겨울·3Q 여름)는 학기 초 에듀세션까지 이어진다(26-3Q는 에듀세션이
// 끝난 2026-10-03까지). 그래서 쿼터마다 끝 날짜를 두고, 시작은 언제나 앞 쿼터 끝 다음 날이다(빈틈·겹침이 없다).
// 끝 날짜는 회장단·총무·admin이 화면에서 정한다(attendance_settings, period_id 'quarters', key '26-3Q.end',
// value 20261003). 정하지 않은 쿼터는 아래 표, 표에도 없으면 기본 규칙을 쓴다.
export type QuarterEnds = Record<string, string>;

// 확인한 쿼터 끝 날짜. 예전 내부운영 시트는 쿼터마다 탭을 새로 썼다('출결(겨울+에듀)'·'출석체크(여름+에듀)' 등).
// scripts/nut/importPastAttendance.ts 미리보기가 탭마다 첫·마지막 기록 날짜를 출력하니, 확인한 날짜를 여기 넣거나
// 화면에서 정한다.
// 2025년부터 방학 쿼터에 에듀세션이 학기 초까지 붙는다(시트 '겨울+에듀'·'여름+에듀' 탭의 마지막 날짜).
export const DEFAULT_QUARTER_ENDS: QuarterEnds = {
  "25-1Q": "2025-04-03", // 겨울+에듀 마지막 기록, 정규플젝은 4/8부터
  "25-3Q": "2025-10-02", // 여름+에듀 마지막 기록, 정규플젝은 10/11부터
  "26-1Q": "2026-04-02", // 겨울+에듀 마지막 기록, 정규플젝은 4/9부터
  "26-3Q": "2026-10-03", // 여름+에듀, 에듀세션 끝
};

// 표에 없는 쿼터. 2024년까지는 에듀세션이 학기 안에 있어 방학 쿼터가 달력대로(1Q 2월 말, 3Q 8월 말) 끝났다.
// 2025년부터는 1Q가 4월 초(겨울+에듀), 3Q가 10월 초(여름+에듀)까지 — 정확한 날은 화면에서 정한다.
const lastDayOfFeb = (year: number) => (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? "02-29" : "02-28");
const fallbackEnd = (year: number, quarter: number) =>
  year <= 2024
    ? [lastDayOfFeb(year), "06-30", "08-31", "12-31"][quarter - 1]!
    : ["04-03", "06-30", "10-03", "12-31"][quarter - 1]!;

export type Quarter = { key: string; year: number; quarter: number; start: string; end: string };

const pad2 = (n: number) => String(n).padStart(2, "0");
const keyOf = (year: number, quarter: number) => `${pad2(year % 100)}-${quarter}Q`;
export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const shift = (year: number, quarter: number, by: number) => {
  const index = year * 4 + quarter - 1 + by;
  return [Math.floor(index / 4), (index % 4) + 1] as const;
};
const endOf = (year: number, quarter: number, ends: QuarterEnds) => {
  const key = keyOf(year, quarter);
  return ends[key] ?? DEFAULT_QUARTER_ENDS[key] ?? `${year}-${fallbackEnd(year, quarter)}`;
};

function quarterFrom(year: number, quarter: number, ends: QuarterEnds): Quarter {
  const [prevYear, prevQuarter] = shift(year, quarter, -1);
  return {
    key: keyOf(year, quarter),
    year,
    quarter,
    start: addDays(endOf(prevYear, prevQuarter, ends), 1),
    end: endOf(year, quarter, ends),
  };
}

// "2026-10-03" → 26-3Q. ends: 저장된 끝 날짜(getQuarterEnds). 쿼터 끝이 해를 넘길 수도 있어서 앞뒤 해까지 본다.
export function quarterOfDate(date: string, ends: QuarterEnds = {}): Quarter {
  const year = Number(date.slice(0, 4));
  for (let index = (year - 1) * 4; index < (year + 2) * 4; index++) {
    const quarter = quarterFrom(Math.floor(index / 4), (index % 4) + 1, ends);
    if (quarter.start <= date && date <= quarter.end) return quarter;
  }
  // ponytail: 저장된 끝 날짜가 꼬였을 때만 온다(저장할 때 막는다). 달력 쿼터로 둔다.
  return quarterFrom(year, [2, 6, 8, 12].findIndex((last) => Number(date.slice(5, 7)) <= last) + 1, ends);
}

// "26-4Q" → 26-4Q. 형식이 틀리면 null.
export function parseQuarter(key: string, ends: QuarterEnds = {}): Quarter | null {
  const match = key.match(/^(\d{2})-([1-4])Q$/);
  return match ? quarterFrom(2000 + Number(match[1]), Number(match[2]), ends) : null;
}

export const nextQuarter = (quarter: Quarter, ends: QuarterEnds = {}) =>
  quarterFrom(...shift(quarter.year, quarter.quarter, 1), ends);
export const previousQuarter = (quarter: Quarter, ends: QuarterEnds = {}) =>
  quarterFrom(...shift(quarter.year, quarter.quarter, -1), ends);

// from부터 to까지, 최근 쿼터가 위로.
export function quarterRange(from: Quarter, to: Quarter, ends: QuarterEnds = {}): Quarter[] {
  const list: Quarter[] = [];
  for (let { year, quarter } = to; year * 4 + quarter >= from.year * 4 + from.quarter; ) {
    list.push(quarterFrom(year, quarter, ends));
    if (--quarter === 0) [year, quarter] = [year - 1, 4];
  }
  return list;
}

// 쿼터 끝 날짜를 end로 바꿔도 되는지. 그 쿼터가 시작 전에 끝나거나 다음 쿼터가 없어지면 안 된다. 되면 null, 아니면 이유.
export function checkQuarterEnd(quarter: Quarter, end: string, ends: QuarterEnds = {}): string | null {
  const next = nextQuarter(quarter, ends);
  if (end < quarter.start) return `${quarter.key}는 ${quarter.start}에 시작해서 그 전에 끝날 수 없습니다.`;
  if (end >= next.end) return `다음 쿼터(${next.key})가 ${next.end}에 끝나서 ${quarter.key}는 그 전에 끝나야 합니다.`;
  return null;
}

const QUARTER_SETTINGS = "quarters";
const toInt = (date: string) => Number(date.replaceAll("-", ""));
const fromInt = (value: number) => String(value).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

export async function getQuarterEnds(): Promise<QuarterEnds> {
  const rows = await prisma.nutAttendanceSetting.findMany({ where: { periodId: QUARTER_SETTINGS } });
  return Object.fromEntries(rows.map((row) => [row.key.replace(/\.end$/, ""), fromInt(row.value)]));
}

// 쿼터 기간을 바꾼다. 끝을 바꾸면 다음 쿼터 시작이, 시작을 바꾸면 앞 쿼터 끝이 따라 바뀐다. 되면 null, 아니면 이유.
export async function saveQuarterDates(key: string, change: { start: string } | { end: string }) {
  const ends = await getQuarterEnds();
  const quarter = parseQuarter(key, ends);
  if (!quarter) return "쿼터 형식이 틀렸습니다.";
  const date = "start" in change ? change.start : change.end;
  if (Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return `${date}는 없는 날짜입니다.`;
  const [target, end] = "start" in change ? [previousQuarter(quarter, ends), addDays(change.start, -1)] : [quarter, change.end];
  const problem = checkQuarterEnd(target, end, ends);
  if (problem) return problem;
  await saveRule(QUARTER_SETTINGS, `${target.key}.end`, toInt(end));
  return null;
}

// 새 쿼터 시작: 목록 맨 위 쿼터(지금 쿼터, 또는 미리 연 쿼터)를 start 전날로 끝내고, 그다음 쿼터가 start부터 시작한다(앞날이면 미리 열어 둔다). 되면 열린 쿼터 키, 아니면 이유.
export async function startNextQuarter(start: string): Promise<{ key: string } | { problem: string }> {
  const ends = await getQuarterEnds();
  const next = nextQuarter(latestOpened(quarterOfDate(todayKst(), ends), ends), ends);
  const problem = await saveQuarterDates(next.key, { start });
  return problem ? { problem } : { key: next.key };
}

// 쿼터 목록의 끝: 지금 쿼터, 또는 끝 날짜를 정해 미리 연 다음 쿼터(저장된 끝 날짜 중 가장 늦은 날의 다음 날이 속한 쿼터).
export function latestOpened(current: Quarter, ends: QuarterEnds): Quarter {
  const last = Object.values(ends).sort().at(-1);
  if (!last || last < current.start) return current;
  const opened = quarterOfDate(addDays(last, 1), ends);
  return opened.year * 4 + opened.quarter > current.year * 4 + current.quarter ? opened : current;
}

// 한국 시간 오늘.
export const todayKst = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);

// 고른 쿼터(없거나 형식이 틀리면 지금 쿼터).
export const quarterOrCurrent = (key: string | null | undefined, ends: QuarterEnds = {}) =>
  (key && parseQuarter(key, ends)) || quarterOfDate(todayKst(), ends);

// 그 쿼터에 활동하던 기수. 반기(1H=1~6월, 2H=7~12월)마다 운영 기수(N, NUT 반기의 operating_cohort)와
// 학기 초에 들어오는 신입 기수(N+1)가 있다. 신입은 학기 쿼터(2Q·4Q)에 들어오므로 방학 쿼터(1Q·3Q)는
// 운영 기수만 있다(방학 프로젝트 인원 = 운영 기수 인원, financeRepository의 산출식과 같다).
// 그래서 한 기수는 신입 학기 → 방학 → 운영 학기, 세 쿼터 동안 활동한다.
export function cohortsInQuarter(quarter: Quarter, operatingCohort: number) {
  return quarter.quarter % 2 === 0 ? [operatingCohort, operatingCohort + 1] : [operatingCohort];
}

// NUT 반기가 없을 때(아주 예전 쿼터): 2026 2H = 19기에서 반기마다 하나씩 센다(pastLedgerImport와 같은 규칙).
export function fallbackOperatingCohort(quarter: Quarter) {
  return 19 + (quarter.year - 2026) * 2 + (quarter.quarter <= 2 ? -1 : 0);
}

// 오늘(KST) 기준 운영 기수. 새 기수가 뽑혀도 지난 기수 회장단 임기(그 반기)가 끝날 때까지는 지난 기수다.
export const currentOperatingCohort = () => fallbackOperatingCohort(quarterOfDate(todayKst()));

// 쿼터 중 초기화(clearedThrough가 쿼터 안). 합계는 그중 가장 최근에 한 초기화 다음 날부터 센다.
// 쿼터 마지막 날까지 초기화한 것은 쿼터가 바뀌며 어차피 새로 시작하는 것이라 합계에 영향이 없다
// (예전에 분기 말마다 손으로 하던 초기화가 지난 쿼터 합계를 0으로 만들지 않게).
export function resetsInQuarter<T extends { clearedThrough: string; createdAt: string }>(resets: T[], quarter: Quarter) {
  const inQuarter = resets
    .filter((reset) => reset.clearedThrough >= quarter.start && reset.clearedThrough <= quarter.end)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const effective = inQuarter.find((reset) => reset.clearedThrough < quarter.end);
  return { resets: inQuarter, clearedThrough: effective?.clearedThrough ?? null };
}

type RosterMember = {
  email: string;
  displayName: string;
  role: string;
  active: boolean;
  claimedPersonEntry: { cohort: string } | null;
};
const isActing = (member: RosterMember) => member.role === "acting" && member.active;
const cohortNumber = (member: RosterMember) => parseInt(member.claimedPersonEntry?.cohort ?? "", 10);

// 쿼터의 명단. 지금 쿼터는 지금 acting인 회원(중간에 나간 사람은 빠진다).
// 지난 쿼터는 그때 활동하던 기수(그핵드인 기수)의 회원과, 그 쿼터에 기록이 있는 회원이다.
export function rosterFor<T extends RosterMember>(
  members: T[],
  { current, cohorts, recordEmails }: { current: boolean; cohorts: number[]; recordEmails: Set<string> },
) {
  return members.filter((member) =>
    current ? isActing(member) : cohorts.includes(cohortNumber(member)) || recordEmails.has(member.email.toLowerCase()),
  );
}

const periodContaining = (quarter: Quarter) => {
  const start = new Date(`${quarter.start}T00:00:00Z`);
  return prisma.nutFinancePeriod.findFirst({ where: { periodStart: { lte: start }, periodEnd: { gte: start } } });
};

// 벌점·벌금 기준을 고칠 반기: 쿼터가 속한 NUT 반기. 없으면 null.
export async function periodForQuarter(quarterKey: string | null | undefined) {
  return (await periodContaining(quarterOrCurrent(quarterKey, await getQuarterEnds())))?.id ?? null;
}

// 쿼터 안의 기록과 명단을 돌려준다. 기록이 없는 사람도 0점으로 보인다.
// 사람은 이메일로 묶는다(동명이인). 이메일 없는 예전 직접 입력 기록은 이름으로 회원을 찾고, 같은 이름이면
// 그 쿼터에 활동하던 사람(지금 쿼터는 acting)을 고른다.
// former: 그 쿼터 명단에 없는 회원(지금 쿼터에서 acting이 아니게 된 회원)의 기록. 화면이 합계에서 뺀다.
// 벌점·벌금 기준은 반기별 설정이라 쿼터가 속한 NUT 반기의 것을 쓴다.
export async function getAttendance(quarterKey: string | null | undefined, viewer: MemberWithOpsRoles | null) {
  const canEdit = viewer ? canEditAttendance(viewer) : false;
  const ends = await getQuarterEnds();
  const current = quarterOfDate(todayKst(), ends);
  const quarter = quarterOrCurrent(quarterKey, ends);
  const [period, first, records, members, resetRows, people] = await Promise.all([
    periodContaining(quarter),
    prisma.nutAttendanceRecord.aggregate({ _min: { date: true } }),
    prisma.nutAttendanceRecord.findMany({
      where: { date: { gte: new Date(`${quarter.start}T00:00:00Z`), lte: new Date(`${quarter.end}T00:00:00Z`) } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prisma.member.findMany({
      where: { role: { not: "admin" } },
      select: { email: true, displayName: true, role: true, active: true, claimedPersonEntry: { select: { id: true, cohort: true, notionPageId: true } } },
    }),
    prisma.nutAttendanceReset.findMany(),
    // 그핵드인 프로필 사진(노션 People). 못 불러와도 출석체크는 보여준다.
    getPeopleList().catch(() => []),
  ]);
  const photoOf = new Map(people.map((person) => [person.notionPageId, person.profileImageUrl]));
  // 기록의 사람(명단 ID) → 이름·그핵드인 페이지·사진. 가입하지 않은 사람(지난 기수)도 명단에 있으면 이름이 맞게 나온다.
  const listed = await directoryPeople(records.map((record) => record.personId));
  const rules = period ? await getRules(period.id) : DEFAULT_RULES;
  const isCurrent = quarter.key === current.key;
  const cohorts = cohortsInQuarter(quarter, period?.operatingCohort ?? fallbackOperatingCohort(quarter));
  const { resets, clearedThrough } = resetsInQuarter(
    resetRows.map((row) => ({ id: row.id, clearedThrough: dateOnly(row.clearedThrough), createdAt: row.createdAt.toISOString() })),
    quarter,
  );

  const preferred = (member: RosterMember) => (isCurrent ? isActing(member) : cohorts.includes(cohortNumber(member)));
  const byEmail = new Map(members.map((member) => [member.email.toLowerCase(), member]));
  const byPerson = new Map(members.flatMap((member) => (member.claimedPersonEntry ? [[member.claimedPersonEntry.id, member] as const] : [])));
  const byName = new Map<string, (typeof members)[number]>();
  members.forEach((member) => {
    const seen = byName.get(member.displayName);
    if (!seen || (!preferred(seen) && preferred(member))) byName.set(member.displayName, member);
  });
  // 명단 ID로 회원을 찾는다. ID가 없는 기록(명단에 없는 사람)만 이메일, 그다음 이름으로 찾는다.
  const matched = records.map((record) => ({
    record,
    member: record.personId
      ? byPerson.get(record.personId)
      : (record.email && byEmail.get(record.email.toLowerCase())) || (record.name ? byName.get(record.name) : undefined),
  }));
  const roster = rosterFor(members, {
    current: isCurrent,
    cohorts,
    recordEmails: new Set(matched.flatMap(({ member }) => (member ? [member.email.toLowerCase()] : []))),
  });
  const inRoster = new Set(roster.map((member) => member.email.toLowerCase()));

  return {
    quarter: { key: quarter.key, start: quarter.start, end: quarter.end, current: isCurrent },
    // 첫 기록의 쿼터부터 지금 쿼터까지(최근 것이 위로).
    quarters: quarterRange(first._min.date ? quarterOfDate(dateOnly(first._min.date), ends) : current, latestOpened(current, ends), ends).map((q) => q.key),
    // 벌점·벌금 기준을 가져온 반기. 없으면 기본값이고 기준을 고칠 수 없다.
    period: period ? { id: period.id, label: period.label } : null,
    cohorts: cohorts.map((cohort) => `${cohort}기`),
    canEdit,
    canStartQuarter: viewer ? canStartQuarter(viewer) : false,
    roster: roster
      .map((member) => ({
        email: member.email.toLowerCase(),
        name: member.displayName,
        cohort: member.claimedPersonEntry ? `${member.claimedPersonEntry.cohort}기` : null,
        personId: member.claimedPersonEntry?.notionPageId ?? null,
        photo: photoOf.get(member.claimedPersonEntry?.notionPageId ?? "") ?? null,
      }))
      .sort((a, b) => (parseInt(a.cohort ?? "", 10) || 999) - (parseInt(b.cohort ?? "", 10) || 999) || a.name.localeCompare(b.name, "ko")),
    // 이 날짜까지의 기록은 초기화돼서 벌점·벌금 합계에 넣지 않는다(기록은 남는다).
    clearedThrough,
    // 이 쿼터 중 초기화 기록(최근 것이 위로).
    resets,
    sessionMinutes: rules.sessionMinutes,
    rules: RULES.map(({ id, label }) => ({ id, label, ...rules.rates[id] })),
    records: matched.map(({ record, member }) => {
      const classified = { type: record.type as AttendanceType, excuse: record.excuse as Excuse, minutesLate: record.minutesLate, tier: record.tier };
      const person = record.personId ? listed.get(record.personId) : undefined;
      return {
        id: record.id,
        date: dateOnly(record.date),
        name: person?.name ?? record.name ?? "",
        personId: person?.personId ?? null,
        email: member?.email.toLowerCase() ?? record.email?.toLowerCase() ?? null,
        former: member != null && !inRoster.has(member.email.toLowerCase()),
        project: record.project,
        ...classified,
        note: record.note,
        source: record.source,
        penalty: penalty(classified, rules),
        cleared: clearedThrough != null && dateOnly(record.date) <= clearedThrough,
      };
    }),
  };
}

export type AttendanceInput = Classifiable & { date: string; name: string; email?: string | null; project?: string | null; note?: string | null };

// 기록할 사람 → 명단 ID. 가입한 회원(이메일)이면 그 프로필, 아니면 이름과 날짜로 명단에서 찾는다.
async function attendee(person: { name?: string | null; email?: string | null }, date: string) {
  const email = person.email?.toLowerCase();
  if (email) {
    const member = await prisma.member.findUnique({ where: { email }, select: { claimedPersonEntry: { select: { id: true } } } });
    if (member?.claimedPersonEntry) return { personId: member.claimedPersonEntry.id, name: null };
  }
  const found = await resolvePerson({ name: person.name }, date);
  return { personId: found.id, name: found.name };
}

export async function saveAttendanceRecord(input: AttendanceInput & { id?: string }) {
  const data = {
    date: new Date(`${input.date}T00:00:00Z`),
    ...(await attendee(input, input.date)),
    email: input.email || null,
    project: input.project || null,
    type: input.type,
    excuse: input.excuse,
    minutesLate: input.type === "late" ? input.minutesLate : null,
    // 사유와 안 맞는 구간(사유를 바꾼 뒤 남은 값)은 버리고 자동으로 돌린다.
    tier: input.type === "late" && input.tier?.startsWith(`late-${input.excuse}-`) ? input.tier : null,
    note: input.note || null,
  };
  if (input.id) await prisma.nutAttendanceRecord.update({ where: { id: input.id }, data });
  else await prisma.nutAttendanceRecord.create({ data: { id: `att-${crypto.randomUUID()}`, source: "직접 입력", ...data } });
}

export async function deleteAttendanceRecord(id: string) {
  await prisma.nutAttendanceRecord.delete({ where: { id } });
}

// ---------- Slack '출석핑' 워크플로 ----------

// Slack 사용자: 명단 ID(못 찾으면 null)와 이름(명단의 이름, 없으면 Slack 이름)·이메일.
export type Person = { id: string | null; name: string; email: string | null };

// 출석 기록 단계: 네 명단을 기록으로 만든다. id에 워크플로 실행 id를 넣어서 Slack이 재전송해도 한 번만 생긴다.
// 사유결석·사유지각은 일단 사유(벌점 없음)로 넣고, 부분사유인지는 화면에서 회장단이 고친다.
export async function recordRollCall(
  executionId: string,
  date: string,
  project: string | null,
  groups: Array<{ people: Person[]; type: AttendanceType; excuse: Excuse }>,
) {
  const rows = groups.flatMap(({ people, type, excuse }) =>
    people.map((person) => ({
      id: `att-${executionId}-${person.email ?? person.name}-${type}`,
      date: new Date(`${date}T00:00:00Z`),
      personId: person.id,
      name: person.id ? null : person.name,
      email: person.email,
      project,
      type,
      excuse,
      source: "Slack",
    })),
  );
  if (rows.length) await prisma.nutAttendanceRecord.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

// '지각했어용' 단계: 그날 그 사람의 결석·지각 기록에 지각 시간을 채운다(결석으로 찍혔어도 늦게 왔으면 지각).
// 명단에 없던 사람이면 무단지각으로 새로 만든다.
export async function recordArrival(executionId: string, date: string, person: Person, minutesLate: number) {
  const day = new Date(`${date}T00:00:00Z`);
  const existing = await prisma.nutAttendanceRecord.findFirst({
    where: {
      date: day,
      type: { in: ["late", "absent"] },
      ...(person.id ? { personId: person.id } : person.email ? { email: person.email } : { name: person.name }),
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    await prisma.nutAttendanceRecord.update({ where: { id: existing.id }, data: { type: "late", minutesLate } });
    return existing.id;
  }
  const id = `att-${executionId}`;
  await prisma.nutAttendanceRecord.upsert({
    where: { id },
    update: { minutesLate },
    create: { id, date: day, personId: person.id, name: person.id ? null : person.name, email: person.email, type: "late", excuse: "unexcused", minutesLate, source: "Slack" },
  });
  return id;
}

// ---------- 벌점 초기화 ----------

export async function clearPenalties(through: string) {
  await prisma.nutAttendanceReset.create({
    data: { id: `att-reset-${crypto.randomUUID()}`, clearedThrough: new Date(`${through}T00:00:00Z`) },
  });
}

// 그 쿼터 중 가장 최근 초기화를 취소한다. 그 전 초기화가 있으면 그것이 다시 기준이 된다.
export async function undoLastClear(quarterKey: string | null | undefined) {
  const quarter = quarterOrCurrent(quarterKey, await getQuarterEnds());
  const last = await prisma.nutAttendanceReset.findFirst({
    where: { clearedThrough: { gte: new Date(`${quarter.start}T00:00:00Z`), lte: new Date(`${quarter.end}T00:00:00Z`) } },
    orderBy: { createdAt: "desc" },
  });
  if (last) await prisma.nutAttendanceReset.delete({ where: { id: last.id } });
}
