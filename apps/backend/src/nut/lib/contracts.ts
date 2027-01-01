import { prisma } from "@/lib/prisma";
import { assertContractProject, assertProjectExists, contractStatusFor, contractTypeFor, personalByDefault } from "./contractProjects";
import { ApiError } from "./errors";

// 프로젝트 계약(발생 기준). 회계 내역은 현금 기준이라 들어온 돈만 안다. 계약은 '받기로 한 돈'을 적어서
// 부가세(공급시기별 매출세액), 원천세(용역비 지급 달), 예상 잔액(받을 돈 − 낼 부가세 − 줄 용역비)을 자동으로 낸다.
// 설계 메모: apps/backend/docs/nut-contracts.md

export const CONTRACT_TYPES = ["regular", "vacation", "side"] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];
export const CONTRACT_STATUSES = ["planned", "signed", "active", "done", "cancelled"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

// 학회 몫(%)과 원천징수율(%, 지방소득세 포함). tax_inputs의 rule:* 키로 고칠 수 있다.
// 정규 학기 프로젝트는 전부 학회, 방학은 공급가액 합계의 절반, 사이드는 25%가 학회 몫이고 나머지는 팀원 용역비다.
// 원천징수율: 인적용역 사업소득은 소득세 3% + 지방소득세 0.3% = 3.3%(소득세법 제129조①3호).
// 2026-12-02 국회를 통과한 개정으로 2027-01-01 이후 지급분부터 소득세 2%(합계 2.2%)다. 일한 때가 아니라 지급한 날로 정한다.
// 설정(rule:withholding-rate)은 2027년 지급분부터의 율이고, 그 전 지급분은 늘 3.3%다(withholdingRateOn).
export type ContractRules = { share: Record<ContractType, number>; withholdingRate: number };
export const DEFAULT_RULES: ContractRules = { share: { regular: 100, vacation: 50, side: 25 }, withholdingRate: 2.2 };
const RATE_CUT_FROM = "2027-01-01";
const RATE_BEFORE_CUT = 3.3;
// 지급일(YYYY-MM-DD 또는 YYYY-MM)의 원천징수율(%).
export const withholdingRateOn = (paidOn: string, rules: Pick<ContractRules, "withholdingRate">) =>
  paidOn.slice(0, 7) < RATE_CUT_FROM.slice(0, 7) ? RATE_BEFORE_CUT : rules.withholdingRate;
export const RULE_KEY = /^rule:(share:(regular|vacation|side)|withholding-rate)$/;

export function rulesFrom(stored: Map<string, number>): ContractRules {
  return {
    share: Object.fromEntries(
      CONTRACT_TYPES.map((type) => [type, stored.get(`rule:share:${type}`) ?? DEFAULT_RULES.share[type]]),
    ) as Record<ContractType, number>,
    withholdingRate: stored.get("rule:withholding-rate") ?? DEFAULT_RULES.withholdingRate,
  };
}

export async function loadRules() {
  const rows = await prisma.nutTaxInput.findMany({ where: { key: { startsWith: "rule:" } } });
  return rulesFrom(new Map(rows.map((row) => [row.key, row.value])));
}

export const vatOf = (supply: number) => Math.round(supply * 0.1);

// 개인 계약의 학회 몫: 기업이 뗀 3.3%를 빼고 남은 돈의 절반. 그때 받은 돈이라 원천징수율 설정과 상관없이 고정이다.
export const PERSONAL_WITHHOLDING_RATE = 3.3;
export const personalClubShare = (amount: number) =>
  Math.round((amount * (100 - PERSONAL_WITHHOLDING_RATE)) / 100 / 2);
// 개인 계약의 기본 인당 금액.
export const PERSONAL_PER_PERSON = 800_000;

// 원천세: 지방소득세는 소득세의 10%라 합계 세율 ÷ 1.1이 소득세율이다. 원 단위 미만이 아니라 10원 미만을 버린다(기존 withholding과 같게).
export function withholdingOf(paid: number, ratePercent: number) {
  const national = Math.floor((paid * ratePercent) / 110 / 10) * 10;
  return national + Math.floor((national * 0.1) / 10) * 10;
}

// 계약 용역비의 원천세. 이미 준 돈(실수령액)은 준 날의 율로, 남은 돈은 줄 날(plannedOn)의 율로 센다 —
// 율이 바뀌어도 이미 다 준 인건비가 다시 계산되어 남은 돈이 생기지 않는다.
export function payoutWithholding(
  payout: number,
  paid: Array<{ date: string; amount: number }>,
  plannedOn: string,
  rules: Pick<ContractRules, "withholdingRate">,
) {
  const netByRate = new Map<number, number>();
  for (const entry of paid) {
    const rate = withholdingRateOn(entry.date, rules);
    netByRate.set(rate, (netByRate.get(rate) ?? 0) + entry.amount);
  }
  const grossByRate = new Map<number, number>();
  let left = payout;
  for (const [rate, net] of netByRate) {
    const gross = Math.min(left, Math.round((net * 100) / (100 - rate)));
    // 사람별로 나눠 줄 때 생기는 원 단위 차이는 남은 돈으로 보지 않는다.
    const counted = left - gross < SETTLED_WITHIN ? left : gross;
    grossByRate.set(rate, counted);
    left -= counted;
  }
  if (left > 0) {
    const rate = withholdingRateOn(plannedOn, rules);
    grossByRate.set(rate, (grossByRate.get(rate) ?? 0) + left);
  }
  return [...grossByRate].reduce((sum, [rate, gross]) => sum + withholdingOf(gross, rate), 0);
}

// 방학 정규 프로젝트의 인건비: 학회 규정상 팀원은 자기 프로젝트가 아니라 그 방학 정규 프로젝트 전체의 평균을 받는다.
// 그래서 같은 분기(pool) 용역비를 모두 더해 참여 인원 수로 비례배분한다. 합계는 그대로다(원 단위까지).
// 인원을 모르는 프로젝트가 하나라도 있으면 그 분기는 나눌 수 없어 프로젝트마다 자기 용역비를 그대로 둔다.
export function poolPayouts(rows: Array<{ id: string; pool: string | null; payout: number; memberCount: number | null }>) {
  const payouts = new Map(rows.map((row) => [row.id, row.payout]));
  for (const pool of new Set(rows.flatMap((row) => (row.pool ? [row.pool] : [])))) {
    const members = rows.filter((row) => row.pool === pool);
    if (members.some((row) => !row.memberCount)) continue;
    const total = members.reduce((sum, row) => sum + row.payout, 0);
    const people = members.reduce((sum, row) => sum + row.memberCount!, 0);
    let counted = 0;
    let given = 0;
    for (const row of members) {
      counted += row.memberCount!;
      const upTo = Math.round((total * counted) / people);
      payouts.set(row.id, upTo - given);
      given = upTo;
    }
  }
  return payouts;
}

export type InstallmentInput = { date: string; supply: number };
export type ContractInput = {
  type: ContractType;
  // 개인 계약(법인화 전, 26-3Q까지): 기업이 팀원 개인마다 인당 금액으로 계약하고 3.3%를 떼서 줬다.
  // 세금계산서·부가세가 없고, 원천징수는 기업이 이미 했다. 학회는 (금액 − 3.3%)의 절반을 팀원에게서 받았다.
  personal?: boolean;
  // 내부 프로젝트(학회 자체 프로젝트): 받는 돈이 없다. 모든 금액을 0으로 보고 수입·부가세·원천세에서 뺀다.
  internal?: boolean;
  status: ContractStatus;
  supplyAmount: number;
  contractDate: string | null;
  schedule: InstallmentInput[];
  payoutMonth: string | null;
  // 실제 입금일('미리 입금됨'으로 적었거나 이은 입금 거래의 날짜). 청구 일정이 없으면 이 날이 공급시기다.
  receivedOn?: string | null;
};

// 청구 일정. 비어 있으면 전액을 입금일(없으면 입금 반기 말)에 청구한다고 본다.
// 세금계산서는 대가를 받기로 한 때(선입금이면 받은 때)에 발급하므로(부가가치세법 제15·17조) 일정의 날짜가 공급시기다.
// periodEnd는 입금 반기의 말일이다(receiptPeriod) — 입금 반기를 옮기면 부가세 과세기간도 같이 옮겨진다.
// 계약일(contract_date)은 화면에서 뺐다. 예전 값이 남아 있어도 부가세 날짜를 붙잡지 않게 쓰지 않는다.
export function installments(contract: ContractInput, periodEnd: string): InstallmentInput[] {
  return contract.schedule.length
    ? contract.schedule
    : [{ date: contract.receivedOn ?? periodEnd, supply: contract.supplyAmount }];
}

// 계약 한 건의 숫자. received·paidOut은 이 계약에 이은 회계 행(수입·지출) 합계.
export function contractNumbers(
  contract: ContractInput,
  rules: ContractRules,
  linked: { received: number; paidOut: number },
  periodEnd: string,
  // 대금과 따로 정한 때: 부가세 공급시기, 용역비 지급일. 없으면 입금 시기(periodEnd)를 따른다.
  // payout·withholding: 이 계약만 봐서는 모르는 값(방학 정규의 비례배분 용역비, 지급일별 율로 센 원천세). contractBook이 준다.
  apart: { supplyDate?: string; payoutEnd?: string; payout?: number; withholding?: number } = {},
) {
  const internal = Boolean(contract.internal);
  const supply = internal ? 0 : contract.supplyAmount;
  const personal = Boolean(contract.personal);
  // 개인 계약은 부가세·용역비·원천세가 없고, 학회 통장에 들어오는 돈은 학회 몫뿐이다(total = 학회 몫).
  const vat = personal ? 0 : vatOf(supply);
  const share = personal ? 50 : rules.share[contract.type];
  const clubShare = personal ? personalClubShare(supply) : Math.round((supply * share) / 100);
  const total = personal ? clubShare : supply + vat;
  // 용역비(원천징수 대상 지급액)는 학회 몫을 뺀 나머지. 팀원은 3.3%를 뗀 돈을 받고, 뗀 돈은 세무서로 간다 —
  // 그래서 학회 통장에서 나가는 돈은 용역비 전액이다.
  const payout = apart.payout ?? (personal ? 0 : supply - clubShare);
  const cancelled = contract.status === "cancelled";
  const outgoing = vat + payout;
  // 입금일을 적었는데(프로젝트 탭 '입금 완료') 이은 입금 거래가 없으면 받은 걸로 본다 — 더 받을 돈이 없다.
  // 실제 수입(수입 계획의 실제)은 그래도 회계 내역에서만 센다. 화면은 '입금 완료'.
  const receivedWithoutRecord = !cancelled && !internal && Boolean(contract.receivedOn) && linked.received === 0;
  return {
    personal,
    internal,
    receivedWithoutRecord,
    supply,
    vat,
    total,
    share,
    clubShare,
    payout,
    withholding: apart.withholding ?? withholdingOf(payout, withholdingRateOn(apart.payoutEnd ?? periodEnd, rules)),
    // 용역비는 인건비 분기(따로 정했거나 이미 지급한 분기)의 말 달, 없으면 입금 시기의 말 달에 준다고 본다.
    payoutMonth: (apart.payoutEnd ?? periodEnd).slice(0, 7),
    received: linked.received,
    paidOut: linked.paidOut,
    // 취소한 계약은 더 받을 돈·낼 돈이 없다(이미 오간 돈은 회계 내역에 그대로 있다).
    toReceive: cancelled || receivedWithoutRecord ? 0 : Math.max(0, total - linked.received),
    toPay: cancelled ? 0 : Math.max(0, outgoing - linked.paidOut),
    // 개인 계약은 세금계산서를 안 끊었으니 부가세 청구 일정이 없다.
    installments: cancelled || personal || internal
      ? []
      : installments(apart.supplyDate ? { ...contract, receivedOn: apart.supplyDate } : contract, periodEnd).map((row) => ({ ...row, vat: vatOf(row.supply) })),
  };
}

export type ContractNumbers = ReturnType<typeof contractNumbers>;

// 예상 잔액에 더할 계약 묶음: + 받을 돈(합계) − 낼 부가세 − 줄 용역비. 이미 이 계약으로 나간 돈은 빼고 센다.
// 부가세는 신고 기한(1·4·7·10월 25일)에 나가서 반기 말 통장에 남아 있을 수도 있지만 학회 돈이 아니다 —
// 예상 잔액은 '쓸 수 있는 돈'으로 보고 미리 뺀다.
// vatInBudget: 예산 트리에 '부가세' 줄이 있으면(periodVat로 계산) 부가세는 그 줄이 남은 예산으로 뺀다 — 여기서는 빼지 않는다.
// payoutInBudget: 예산에 '인건비' 대분류가 있으면(periodPayout) 용역비도 그 줄로 뺀다.
export function projectContracts(rows: ContractNumbers[], { vatInBudget = false, payoutInBudget = false } = {}) {
  const sum = (pick: (row: ContractNumbers) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const live = (row: ContractNumbers) => row.toReceive > 0 || row.toPay > 0;
  return {
    toReceive: sum((row) => row.toReceive),
    vat: vatInBudget ? 0 : sum((row) => (live(row) ? row.vat : 0)),
    vatInBudget,
    payout: payoutInBudget ? 0 : sum((row) => (live(row) ? row.payout : 0)),
    payoutInBudget,
    paidOut: sum((row) => (live(row) ? row.paidOut : 0)),
    toPay: sum((row) => Math.max(0, row.toPay - (vatInBudget ? row.vat : 0) - (payoutInBudget ? row.payout : 0))),
  };
}

// 부가세 과세기간·원천세 지급 달별 계약 예상. 세금 탭이 회계 기준 숫자 옆에 보여준다.
export function vatForecast(rows: Array<{ name: string } & ContractNumbers>, start: string, end: string) {
  const lines = rows.flatMap((row) =>
    row.installments
      .filter((item) => item.date >= start && item.date <= end)
      .map((item) => ({ name: row.name, date: item.date, supply: item.supply, vat: item.vat })),
  );
  return {
    supply: lines.reduce((total, line) => total + line.supply, 0),
    outputTax: lines.reduce((total, line) => total + line.vat, 0),
    lines: lines.sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function withholdingForecast(rows: Array<{ name: string } & ContractNumbers>, month: string) {
  const due = rows.filter((row) => row.payout > 0 && row.installments.length && row.payoutMonth === month);
  return {
    paid: due.reduce((total, row) => total + row.payout, 0),
    tax: due.reduce((total, row) => total + row.withholding, 0),
    names: due.map((row) => row.name),
    // 계약별 용역비. 간이지급명세서 초안의 줄이 된다(받는 사람별로는 화면에서 나눠 적는다).
    lines: due.map((row) => ({ name: row.name, paid: row.payout, tax: row.withholding })),
  };
}

// ---------- DB ----------

const dateOnly = (value: Date) => value.toISOString().slice(0, 10);

export function toContractInput(row: {
  type: string;
  status: string;
  supplyAmount: bigint;
  contractDate: Date | null;
  schedule: unknown;
  payoutMonth: string | null;
  personal: boolean;
  internal?: boolean;
  receivedOn?: Date | null;
}): ContractInput {
  return {
    personal: row.personal,
    internal: Boolean(row.internal),
    type: (CONTRACT_TYPES as readonly string[]).includes(row.type) ? (row.type as ContractType) : "regular",
    status: (CONTRACT_STATUSES as readonly string[]).includes(row.status) ? (row.status as ContractStatus) : "planned",
    supplyAmount: Number(row.supplyAmount),
    contractDate: row.contractDate ? dateOnly(row.contractDate) : null,
    schedule: Array.isArray(row.schedule) ? (row.schedule as InstallmentInput[]) : [],
    payoutMonth: row.payoutMonth,
    receivedOn: row.receivedOn ? dateOnly(row.receivedOn) : null,
  };
}

// 계약별로 이은 회계 행 합계.
export function linkedSums(entries: Array<{ contractId: string | null; income: bigint; expense: bigint }>) {
  const sums = new Map<string, { received: number; paidOut: number }>();
  for (const entry of entries) {
    if (!entry.contractId) continue;
    const sum = sums.get(entry.contractId) ?? { received: 0, paidOut: 0 };
    sum.received += Number(entry.income);
    sum.paidOut += Number(entry.expense);
    sums.set(entry.contractId, sum);
  }
  return sums;
}

// 프로젝트를 잇지 않은 계약의 저장된 이름. 예전에는 '기업 · 프로젝트'로 저장했으므로 ' · ' 앞(기업 이름)만 쓴다.
export const companyOnlyName = (name: string) => name.split(" · ")[0]!.trim() || name;

// 모든 반기의 계약(세금 탭은 회계연도·과세기간 단위라 반기를 가로지른다).
export async function allContractNumbers() {
  const book = await contractBook();
  return { rules: book.rules, rows: book.rows.map((row) => ({ id: row.id, name: row.name, ...row.numbers })) };
}

// ---------- 입금 반기와 수입 계획 ----------
// 프로젝트 수입의 원천은 계약 하나다. 수입 계획의 프로젝트 줄('26-2 정규 프로젝트' 등)은 손으로 적지 않고,
// 그 반기에 들어올 계약의 합계금액으로 계산한다(입금 반기 기준). 4Q 정규는 보통 다음 반기(다음 총무)에 들어온다.

// 반기 id는 "YYYY-1h"(1–6월) | "YYYY-2h"(7–12월)이다(nut.finance_periods.id).
export const nextPeriodId = (periodId: string) =>
  periodId.endsWith("1h") ? `${periodId.slice(0, 4)}-2h` : `${Number(periodId.slice(0, 4)) + 1}-1h`;
export const periodEndOf = (periodId: string) => `${periodId.slice(0, 4)}-${periodId.endsWith("1h") ? "06-30" : "12-31"}`;
const periodStartOf = (periodId: string) => `${periodId.slice(0, 4)}-${periodId.endsWith("1h") ? "01-01" : "07-01"}`;
export const inPeriod = (date: string, periodId: string) => date >= periodStartOf(periodId) && date <= periodEndOf(periodId);

// ---------- 분기 ----------
// 대금·부가세·인건비는 오가는 때가 서로 다를 수 있어 저마다 분기("2027-1q")로 정한다. 예산은 그 분기가 든 반기에 잡힌다.
export const QUARTER_ID = /^\d{4}-[1-4]q$/;
export const periodOfQuarter = (id: string) => `${id.slice(0, 4)}-${Number(id[5]) <= 2 ? "1h" : "2h"}`;
export const quarterEndOf = (id: string) => `${id.slice(0, 4)}-${["03-31", "06-30", "09-30", "12-31"][Number(id[5]) - 1]}`;
export const quarterOfDay = (date: string) => `${date.slice(0, 4)}-${Math.ceil(Number(date.slice(5, 7)) / 3)}q`;
const previousQuarter = (id: string) => (id[5] === "1" ? `${Number(id.slice(0, 4)) - 1}-4q` : `${id.slice(0, 4)}-${Number(id[5]) - 1}q`);
// 거래의 분기: 거래 날짜의 분기. 다른 반기 예산으로 넣은 거래(1월에 나간 지난 반기 돈)는 예산 반기의 마지막 분기로 본다.
const entryQuarter = (entry: { date: string; periodId: string }) =>
  inPeriod(entry.date, entry.periodId) ? quarterOfDay(entry.date) : quarterOfDay(periodEndOf(entry.periodId));

type PaidEntry = { date: string; periodId: string; amount: number };
// 이만큼 안쪽으로 남으면 다 낸 것으로 본다(사람별로 나눠 줄 때 생기는 원 단위 차이).
const SETTLED_WITHIN = 1000;

// 부가세·인건비·원천세가 나가는 때: 다 냈으면 낸 분기(paid) → 직접 정한 분기(set) → 일부라도 냈으면 그 분기(paid) →
// 따라가는 것(부가세·인건비는 대금 receipt, 원천세는 인건비 payroll).
// plan: 반기 예산에 잡히는 금액. 이미 낸 돈은 낸 반기에 남고, 아직 안 낸 돈만 정한 분기로 간다(낸 돈을 두 번 잡지 않게).
// followQuarter: 직접 정하지 않으면 따라갈 분기.
export type PartTiming = {
  periodId: string;
  quarter: string | null;
  source: "set" | "paid" | "receipt" | "payroll";
  // 이은 지급 거래의 마지막 분기(직접 정한 분기가 이겨도 준다 — 화면의 분기 메뉴가 쓴다).
  paidQuarter?: string;
  followQuarter?: string;
  // 다 냈다. 더 옮길 돈이 없다.
  settled?: boolean;
  plan: Array<{ periodId: string; amount: number }>;
};
export function partTiming(
  total: number,
  set: string | null,
  paid: PaidEntry[],
  follow: { periodId: string; quarter: string | null; source: "receipt" | "payroll" },
): PartTiming {
  const last = paid.map(entryQuarter).sort().at(-1);
  const rest = total - paid.reduce((sum, entry) => sum + entry.amount, 0);
  const settled = Boolean(last) && rest < SETTLED_WITHIN;
  const at = settled || (last && !set)
    ? { periodId: periodOfQuarter(last!), quarter: last!, source: "paid" as const }
    : set
      ? { periodId: periodOfQuarter(set), quarter: set, source: "set" as const }
      : { periodId: follow.periodId, quarter: follow.quarter, source: follow.source };
  // 낸 돈은 앞 반기부터 총액까지만 채우고, 남은 돈은 위에서 정한 반기에 더한다.
  const plan = new Map<string, number>();
  let left = total;
  for (const entry of [...paid].sort((a, b) => a.periodId.localeCompare(b.periodId))) {
    const amount = Math.min(left, entry.amount);
    if (amount > 0) plan.set(entry.periodId, (plan.get(entry.periodId) ?? 0) + amount);
    left -= amount;
  }
  if (left > 0) plan.set(at.periodId, (plan.get(at.periodId) ?? 0) + left);
  return {
    ...at,
    ...(last && { paidQuarter: last }),
    ...(follow.quarter && { followQuarter: follow.quarter }),
    ...(settled && { settled }),
    plan: [...plan].map(([periodId, amount]) => ({ periodId, amount })),
  };
}
// 입금 반기만 알 때 보여 줄 분기: 프로젝트와 같은 반기면 프로젝트 분기, 넘어갔으면 그 반기의 첫 분기(4Q 프로젝트 → 다음 해 1Q).
export function assumedQuarter(periodId: string, project: { year: number; quarter: number }) {
  const own = `${project.year}-${project.quarter}q`;
  return periodOfQuarter(own) === periodId ? own : `${periodId.slice(0, 4)}-${periodId.endsWith("1h") ? 1 : 3}q`;
}
export const plannedIn = (part: PartTiming, periodId: string) => part.plan.find((item) => item.periodId === periodId)?.amount ?? 0;

// 납부 분기를 따로 정한 부가세의 공급시기. 부가세는 과세 분기 다음 달 25일에 내므로 납부 분기의 바로 앞 분기 매출이다.
// 입금일로 본 과세기간(반기)과 같으면 입금일을 그대로 쓴다(undefined).
export function supplyDateFor(vatQuarter: string | null, natural: string): string | undefined {
  if (!vatQuarter) return undefined;
  const end = quarterEndOf(previousQuarter(vatQuarter));
  return periodOfQuarter(quarterOfDay(end)) === periodOfQuarter(quarterOfDay(natural)) ? undefined : end;
}

export type ReceiptSource = "received" | "override" | "rule";

// 입금 반기: 이은 입금 거래가 있으면 마지막 입금의 반기 → 직접 정한 반기('미리 입금됨') → 규칙.
// 규칙: 방학(1·3Q)은 같은 반기, 정규(2·4Q)·사이드는 다음 반기.
export function receiptPeriod(
  contract: { type: ContractType; periodId: string; receiptPeriodId: string | null },
  receivedPeriodIds: string[] = [],
  // 일부만 받은 계약의 남은 돈을 받을 분기(직접 정함). 마지막으로 받은 반기보다 뒤면 이 분기를 따른다.
  restQuarter: string | null = null,
): { periodId: string; source: ReceiptSource } {
  const last = [...receivedPeriodIds].sort().at(-1);
  if (last && restQuarter && periodOfQuarter(restQuarter) > last) return { periodId: periodOfQuarter(restQuarter), source: "override" };
  if (last) return { periodId: last, source: "received" };
  if (contract.receiptPeriodId) return { periodId: contract.receiptPeriodId, source: "override" };
  return { periodId: contract.type === "vacation" ? contract.periodId : nextPeriodId(contract.periodId), source: "rule" };
}

// 계약의 분기: DH 프로젝트의 분기. 프로젝트가 없으면(예전 행) 반기와 유형으로 짐작한다.
export function contractQuarter(
  type: ContractType,
  periodId: string,
  project?: { year: number | null; quarter: number | null } | null,
) {
  if (project?.year && project.quarter) return { year: project.year, quarter: project.quarter };
  const first = periodId.endsWith("1h");
  return { year: Number(periodId.slice(0, 4)), quarter: type === "vacation" ? (first ? 1 : 3) : first ? 2 : 4 };
}

// 예전 시트의 수입 줄 이름. 2Q '26-1', 3Q '26-S'(여름), 4Q '26-2', 1Q는 전 해 겨울 '26-W'(27-1Q).
export function incomeGroupName(year: number, quarter: number, type: ContractType) {
  const yy = (value: number) => String(value % 100).padStart(2, "0");
  const term = quarter === 1 ? `${yy(year - 1)}-W` : `${yy(year)}-${quarter === 2 ? "1" : quarter === 3 ? "S" : "2"}`;
  return `${term} ${type === "side" ? "비정규" : type === "vacation" ? "방학" : "정규"} 프로젝트`;
}

// 계약 한 건이 반기마다 들어오는 돈: 이미 받은 돈은 받은 반기에, 남은 돈은 입금 반기(받은 반기보다 앞서면 마지막 받은 반기)에.
export function receiptPlan(
  landing: string,
  receivedByPeriod: Map<string, number>,
  toReceive: number,
): Array<{ periodId: string; amount: number }> {
  const plan = new Map(receivedByPeriod);
  const lastReceived = [...receivedByPeriod.keys()].sort().at(-1);
  const rest = lastReceived && lastReceived > landing ? lastReceived : landing;
  if (toReceive > 0) plan.set(rest, (plan.get(rest) ?? 0) + toReceive);
  return [...plan].map(([periodId, amount]) => ({ periodId, amount }));
}

export type BookRow = {
  id: string;
  name: string;
  periodId: string;
  group: string;
  receipt: { periodId: string; source: ReceiptSource; quarter: string | null };
  vat: PartTiming;
  payroll: PartTiming;
  withholding: PartTiming;
  // 이 계약에 이은 지출(반기별).
  paidOutByPeriod: Map<string, number>;
  plan: Array<{ periodId: string; amount: number }>;
  numbers: ContractNumbers;
};

// 이 반기에 나가는 부가세·인건비가 있는 계약(예산의 부가세 줄, 인건비·원천징수세 줄). 금액은 이 반기에 잡히는 몫이다.
// payout은 이 반기의 인건비(팀원 통장) + 원천세라, periodPayout의 payout − withholding이 이 반기 인건비가 된다.
const partNumbers = (row: Pick<BookRow, "vat" | "payroll" | "withholding" | "numbers">, periodId: string): ContractNumbers => {
  const withholding = plannedIn(row.withholding, periodId);
  return { ...row.numbers, vat: plannedIn(row.vat, periodId), payout: plannedIn(row.payroll, periodId) + withholding, withholding };
};
export function partsIn(rows: BookRow[], periodId: string) {
  const here = rows.map((row) => ({ ...row, numbers: partNumbers(row, periodId) }));
  return { vat: here.filter((row) => row.numbers.vat > 0), payroll: here.filter((row) => row.numbers.payout > 0) };
}

// 예상 잔액용: 이 반기에 오가는 부분만 남긴 계약 숫자. 이 반기에 이미 낸 돈은 낼 돈에서 뺀다.
export function numbersIn(
  row: Pick<BookRow, "receipt" | "vat" | "payroll" | "withholding" | "paidOutByPeriod" | "numbers">,
  periodId: string,
): ContractNumbers {
  const here = partNumbers(row, periodId);
  return {
    ...here,
    toReceive: row.receipt.periodId === periodId ? row.numbers.toReceive : 0,
    toPay: Math.min(row.numbers.toPay, Math.max(0, here.vat + here.payout - (row.paidOutByPeriod.get(periodId) ?? 0))),
  };
}

// 반기의 프로젝트 수입 줄: 그 반기에 들어올 계약 합계(이름별).
export type IncomeGroupContract = { id: string; name: string; amount: number; pastProjectId?: string | null };
export function incomeGroups(
  periodId: string,
  rows: Array<Pick<BookRow, "id" | "name" | "group" | "plan" | "numbers"> & { pastProjectId?: string | null }>,
) {
  const groups = new Map<string, { budget: number; contracts: IncomeGroupContract[] }>();
  for (const row of rows) {
    const here = row.plan.filter((item) => item.periodId === periodId);
    if (!here.length) continue;
    const amount = here.reduce((sum, item) => sum + item.amount, 0);
    const group = groups.get(row.group) ?? { budget: 0, contracts: [] };
    group.budget += amount;
    group.contracts.push({ id: row.id, name: row.name, amount, pastProjectId: row.pastProjectId ?? null });
    groups.set(row.group, group);
  }
  return groups;
}

// 더미 프로젝트(아직 이을 계약이 없는 예상 수입)를 그룹 금액에 더한다: 그룹 계획 금액 = 계약 합계 + 더미 합계.
export function addPlaceholders(groups: ReturnType<typeof incomeGroups>, placeholders: Array<{ groupName: string; amount: number }>) {
  for (const placeholder of placeholders) {
    const group = groups.get(placeholder.groupName) ?? { budget: 0, contracts: [] };
    group.budget += placeholder.amount;
    groups.set(placeholder.groupName, group);
  }
  return groups;
}

// 부가세·인건비 예산 계산용: 더미 프로젝트를 그룹별로 합친 '계약 없는 수입 줄'.
export function placeholderLines(placeholders: Array<{ groupName: string; amount: number }>) {
  const sums = new Map<string, number>();
  placeholders.forEach((p) => sums.set(p.groupName, (sums.get(p.groupName) ?? 0) + p.amount));
  return [...sums].map(([name, budget]) => ({ name, budget }));
}

// 저장된 수입 계획 줄 + 계약에서 계산한 프로젝트 줄. 같은 이름의 저장된 줄(예전에 손으로 적은 줄)은 계획 금액을
// 계약 합계로 바꾼다 — 같은 돈을 두 번 세지 않는다. 저장된 줄이 없는 그룹은 새 줄(id auto:…)로 붙인다.
// contractGroups는 계약이 하나라도 있는 그룹 이름 전부다. 그 그룹의 계약이 모두 다른 반기로 옮겨 갔으면 이 반기 줄은 0원이다
// (예전에 손으로 적은 금액이 되살아나면 다음 반기와 두 번 센다). 계약이 아직 없는 그룹(예: 다음 겨울 방학)은 손으로 적은 대로.
// 실제 수입은 지금처럼 같은 이름의 회계 수입으로 센다(거래 내역의 수입 항목 이름 = 줄 이름).
export function mergeIncomeLines<T extends { id: string; name: string; budget: number; sortOrder: number }>(
  periodId: string,
  stored: T[],
  groups: ReturnType<typeof incomeGroups>,
  contractGroups: Set<string> = new Set(groups.keys()),
) {
  const lastOrder = stored.reduce((max, line) => Math.max(max, line.sortOrder), 0);
  const names = new Set(stored.map((line) => line.name));
  const merged = stored.map((line) => {
    const group = groups.get(line.name) ?? (contractGroups.has(line.name) ? { budget: 0, contracts: [] } : undefined);
    return group ? { ...line, budget: group.budget, contracts: group.contracts } : { ...line, contracts: undefined };
  });
  const added = [...groups]
    .filter(([name]) => !names.has(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, group], index) => ({
      id: `auto:${periodId}:${name}`,
      name,
      budget: group.budget,
      sortOrder: lastOrder + index + 1,
      contracts: group.contracts,
    }));
  return { lines: merged, added };
}

// 예산의 '부가세' 줄: 이 반기에 나가는 프로젝트 부가세(partsIn). 납부 분기를 따로 안 정했으면 입금 반기를 따라간다(손으로 적지 않는다).
// 계약이 있는 돈은 계약의 부가세, 계약이 아직 없는 프로젝트 수입 줄(예: 다음 겨울 방학 예상)은 계획 금액(부가세 포함)의 1/11.
// 법인화 전(26-3Q까지) 분기의 줄은 개인 계약이라 부가세가 없다.
export function periodVat(
  landing: Array<{ id?: string; name: string; numbers: Pick<ContractNumbers, "vat" | "installments"> }>,
  incomeLines: Array<{ name: string; budget: number; contracts?: unknown }>,
) {
  const lines: Array<{ name: string; contractId?: string; vat: number }> = [
    // 청구 일정이 없는 계약(취소·개인·내부)은 부가세가 없다.
    ...landing
      .filter((row) => row.numbers.vat > 0 && row.numbers.installments.length > 0)
      .map((row) => ({ name: row.name, contractId: row.id, vat: row.numbers.vat })),
    ...incomeLines.flatMap((line) => {
      const quarter = line.contracts ? null : groupQuarter(line.name);
      return quarter && !personalByDefault(quarter.year, quarter.quarter) && line.budget > 0
        ? [{ name: line.name, vat: Math.round(line.budget / 11) }]
        : [];
    }),
  ];
  return { total: lines.reduce((sum, line) => sum + line.vat, 0), lines };
}

// 예산의 '인건비' 대분류(그 아래 첫 항목): 이 반기에 인건비가 나가는 프로젝트(partsIn)의 팀원 몫(용역비 = 공급가액 − 학회 몫).
// 부가세 줄처럼 손으로 적지 않는다. 규칙은 계약과 같다: 정규 100%·방학 50%·사이드 25%(설정 탭 규칙).
// 계약이 있는 돈은 계약의 용역비, 계약이 아직 없는 프로젝트 수입 줄은 계획 금액(부가세 포함)에서 공급가액(10/11)을 구해 같은 비율로.
// withholding은 용역비에서 떼어 세무서로 내는 원천세. 예산에 '세금 > 원천징수세' 줄이 있으면 인건비 줄은 용역비 − 원천세
// (팀원 통장으로 가는 돈), 원천징수세 줄은 원천세가 된다. 둘을 더하면 용역비 전액이다.
// 개인 계약(법인화 전)·내부·취소 계약은 학회가 팀원에게 줄 돈이 없다.
export function periodPayout(
  landing: Array<{ id?: string; name: string; group?: string; numbers: Pick<ContractNumbers, "payout" | "withholding" | "installments"> }>,
  incomeLines: Array<{ name: string; budget: number; contracts?: unknown }>,
  rules: ContractRules,
) {
  const typeOf = (name: string): ContractType | null =>
    name.includes("비정규") ? "side" : name.includes("방학") ? "vacation" : name.includes("정규") ? "regular" : null;
  const lines: Array<{ name: string; contractId?: string; group?: string; payout: number; withholding: number }> = [
    ...landing
      .filter((row) => row.numbers.payout > 0 && row.numbers.installments.length > 0)
      .map((row) => ({
        name: row.name,
        contractId: row.id,
        group: row.group && payrollGroup(row.group),
        payout: row.numbers.payout,
        withholding: row.numbers.withholding,
      })),
    ...incomeLines.flatMap((line) => {
      const quarter = line.contracts ? null : groupQuarter(line.name);
      const type = typeOf(line.name);
      if (!quarter || !type || personalByDefault(quarter.year, quarter.quarter) || line.budget <= 0) return [];
      const supply = Math.round((line.budget * 10) / 11);
      const payout = supply - Math.round((supply * rules.share[type]) / 100);
      return payout > 0
        ? [{ name: line.name, group: payrollGroup(line.name), payout, withholding: withholdingOf(payout, withholdingRateOn(quarterEndOf(`${quarter.year}-${quarter.quarter}q`), rules)) }]
        : [];
    }),
  ];
  return {
    total: lines.reduce((sum, line) => sum + line.payout, 0),
    withholding: lines.reduce((sum, line) => sum + line.withholding, 0),
    lines,
  };
}

// 예산의 프로젝트 계산 줄(부가세·인건비·원천징수세) 아래 프로젝트별 하위 줄: 예산은 그 프로젝트 몫, 쓴 돈은 그 줄의 거래 중
// 그 프로젝트 돈. 거래에 이은 계약이 있으면 그 계약, 없으면 내용(detail)에 프로젝트 이름(분기 표시 뺀)이 하나만 들어 있을 때 그 프로젝트로 센다
// ('인포시즈 용역비 (박지윤, 2)'). 어느 쪽도 아니면 '프로젝트 미연결' 줄로 모은다 — 하위 줄의 쓴 돈 합이 항목의 쓴 돈과 맞는다.
export const UNLINKED_PROJECT = "프로젝트 미연결";
// 거래 내용에 프로젝트 이름이 들어 있는지. 이름 끝의 분기 표시('인포시즈 (26.4Q-S)')는 거래 내용에 없으니 떼고 찾는다.
const mentions = (detail: string | null, projectName: string) => {
  const base = projectName.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return Boolean(base) && (detail ?? "").includes(base);
};
export function projectLineSpend<L extends { name: string; contractId?: string; budget: number }>(
  lines: L[],
  entries: Array<{ contractId: string | null; detail: string | null; expense: number }>,
) {
  const spent = lines.map(() => 0);
  let other = 0;
  for (const entry of entries) {
    if (!entry.expense) continue;
    let index = entry.contractId ? lines.findIndex((line) => line.contractId === entry.contractId) : -1;
    if (index < 0) {
      const hits = lines.flatMap((line, i) => (mentions(entry.detail, line.name) ? [i] : []));
      if (hits.length === 1) index = hits[0]!;
    }
    if (index < 0) other += entry.expense;
    else spent[index]! += entry.expense;
  }
  return [
    ...lines.map((line, i) => ({ ...line, spent: spent[i]! })),
    ...(other ? [{ name: UNLINKED_PROJECT, budget: 0, spent: other }] : []),
  ];
}

// 예산 인건비의 묶음 이름: 수입 그룹('26-S 방학 프로젝트', '26-2 비정규 프로젝트')을 분기와 정규·비정규로.
// 방학·정규 프로젝트는 '정규', 사이드는 '비정규'(Jay: 3Q 정규 / 3Q 비정규 / 4Q 비정규 프로젝트 인건비).
export function payrollGroup(groupName: string) {
  const quarter = groupQuarter(groupName);
  if (!quarter) return undefined;
  return `${quarter.quarter}Q ${groupName.includes("비정규") ? "비정규" : "정규"} 프로젝트 인건비`;
}

// 반기마다 늘 보이는 인건비 묶음(돈이 없어도 0원으로). 방학 분기(1·3Q)는 정규(방학)·비정규, 학기 분기(2·4Q)는 비정규만
// — 학기 정규 프로젝트는 학회 몫이 100%라 인건비가 없다.
export function payrollGroupsFor(periodId: string) {
  const [vacation, semester] = periodId.endsWith("-1h") ? [1, 2] : [3, 4];
  return [`${vacation}Q 정규 프로젝트 인건비`, `${vacation}Q 비정규 프로젝트 인건비`, `${semester}Q 비정규 프로젝트 인건비`];
}

// incomeGroupName의 반대: '26-2 정규 프로젝트' → 2026 4Q, '26-W 방학 프로젝트' → 2027 1Q. 프로젝트 줄이 아니면 null.
export function groupQuarter(name: string) {
  const match = /^(\d{2})-([12SW]) (정규|비정규|방학) 프로젝트$/.exec(name.trim());
  if (!match) return null;
  const year = 2000 + Number(match[1]);
  return match[2] === "W" ? { year: year + 1, quarter: 1 } : { year, quarter: { "1": 2, S: 3, "2": 4 }[match[2] as "1" | "S" | "2"] };
}

type Db = Pick<typeof prisma, "nutProjectContract" | "nutLedgerEntry" | "pastProject" | "nutTaxInput">;

// 모든 계약 + 입금 반기·반기별 입금 계획. 표가 작아(반기에 열몇 건) 늘 전부 읽는다.
export async function contractBook(db: Db = prisma) {
  const [contracts, rules] = await Promise.all([
    db.nutProjectContract.findMany({ orderBy: { createdAt: "asc" } }),
    loadRules(),
  ]);
  const ids = contracts.map((contract) => contract.id);
  const [entries, projects] = await Promise.all([
    db.nutLedgerEntry.findMany({
      where: { contractId: { in: ids } },
      select: { contractId: true, income: true, expense: true, periodId: true, transactionDate: true, bucket: true },
    }),
    db.pastProject.findMany({
      where: { id: { in: contracts.flatMap((contract) => (contract.pastProjectId ? [contract.pastProjectId] : [])) } },
      select: { id: true, year: true, quarter: true, company: { select: { name: true } } },
    }),
  ]);
  const linked = linkedSums(entries);
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const quarterOf = (contract: (typeof contracts)[number]) =>
    contractQuarter(toContractInput(contract).type, contract.periodId, contract.pastProjectId ? projectById.get(contract.pastProjectId) : null);
  const payouts = poolPayouts(
    contracts.map((contract) => {
      const input = toContractInput(contract);
      const { year, quarter } = quarterOf(contract);
      const pooled = input.type === "vacation" && !input.personal && !input.internal && input.status !== "cancelled";
      return {
        id: contract.id,
        pool: pooled ? `${year}-${quarter}q` : null,
        payout: contractNumbers(input, rules, { received: 0, paidOut: 0 }, periodEndOf(contract.periodId)).payout,
        memberCount: contract.memberCount,
      };
    }),
  );
  const rows = contracts.map((contract): BookRow & { quarter: { year: number; quarter: number }; pastProjectId: string | null } => {
    const input = toContractInput(contract);
    const incomes = entries.filter((entry) => entry.contractId === contract.id && entry.income > 0n);
    const receivedByPeriod = new Map<string, number>();
    incomes.forEach((entry) =>
      receivedByPeriod.set(entry.periodId, (receivedByPeriod.get(entry.periodId) ?? 0) + Number(entry.income)),
    );
    const sums = linked.get(contract.id) ?? { received: 0, paidOut: 0 };
    const payout = payouts.get(contract.id)!;
    // 때와 상관없는 금액(부가세·용역비·더 받을 돈).
    const base = contractNumbers(input, rules, sums, periodEndOf(contract.periodId));
    const landing = receiptPeriod(
      { type: input.type, periodId: contract.periodId, receiptPeriodId: contract.receiptPeriodId },
      [...receivedByPeriod.keys()],
      base.toReceive > 0 ? contract.receiptQuarter : null,
    );
    const asEntry = (entry: (typeof entries)[number]) => ({ date: dateOnly(entry.transactionDate), periodId: entry.periodId });
    const quarter = quarterOf(contract);
    // 입금 분기: 받은 거래·입금일의 분기, 아니면 직접 정한 분기(입금 반기와 맞을 때만), 아니면 반기에서 짐작한 분기.
    const knownQuarter =
      landing.source === "received"
        ? incomes.map((entry) => entryQuarter(asEntry(entry))).sort().at(-1)
        : input.receivedOn
          ? quarterOfDay(input.receivedOn)
          : contract.receiptQuarter;
    const receipt = {
      ...landing,
      quarter: knownQuarter && periodOfQuarter(knownQuarter) === landing.periodId ? knownQuarter : assumedQuarter(landing.periodId, quarter),
    };
    const receiptEnd = quarterEndOf(receipt.quarter);
    const expenses = entries.filter((entry) => entry.contractId === contract.id && entry.expense > 0n);
    const paidOutByPeriod = new Map<string, number>();
    expenses.forEach((entry) =>
      paidOutByPeriod.set(entry.periodId, (paidOutByPeriod.get(entry.periodId) ?? 0) + Number(entry.expense)),
    );
    const paid = (word: string) =>
      expenses.filter((entry) => entry.bucket.includes(word)).map((entry) => ({ ...asEntry(entry), amount: Number(entry.expense) }));
    const withReceipt = { periodId: receipt.periodId, quarter: receipt.quarter, source: "receipt" as const };
    const vat = partTiming(base.vat, contract.vatQuarter, paid("부가세"), withReceipt);
    const paidPayroll = paid("인건비");
    const tax = payoutWithholding(payout, paidPayroll, quarterEndOf(contract.payoutQuarter ?? receipt.quarter), rules);
    const payroll = partTiming(payout - tax, contract.payoutQuarter, paidPayroll, withReceipt);
    // 원천세는 지급한 다음 달 10일에 내서 인건비와 반기가 갈릴 수 있다.
    const withholding = partTiming(tax, contract.withholdingQuarter, paid("원천"), {
      periodId: payroll.periodId,
      quarter: payroll.quarter,
      source: "payroll",
    });
    // 입금일을 안 적었으면 이은 입금 거래의 마지막 날짜를 쓴다(부가세 공급시기).
    const lastIncome = incomes.map((entry) => dateOnly(entry.transactionDate)).sort().at(-1);
    const receivedOn = input.receivedOn ?? lastIncome ?? null;
    const numbers = contractNumbers({ ...input, receivedOn }, rules, sums, receiptEnd, {
      supplyDate: supplyDateFor(contract.vatQuarter, receivedOn ?? receiptEnd),
      payoutEnd: payroll.source !== "receipt" && payroll.quarter ? quarterEndOf(payroll.quarter) : undefined,
      payout,
      withholding: tax,
    });
    return {
      id: contract.id,
      // 화면에 보일 이름: 이은 프로젝트의 기업 이름. 프로젝트를 잇지 않은 계약만 저장된 이름을 쓴다.
      name: (contract.pastProjectId && projectById.get(contract.pastProjectId)?.company.name) || companyOnlyName(contract.name),
      periodId: contract.periodId,
      pastProjectId: contract.pastProjectId,
      quarter,
      group: incomeGroupName(quarter.year, quarter.quarter, input.type),
      receipt,
      vat,
      payroll,
      withholding,
      paidOutByPeriod,
      // 입금일만 적은 '입금 완료'(거래 기록 없음)도 입금 반기 수입 계획에 남긴다 — 받은 돈이다.
      plan:
        contract.status === "cancelled"
          ? [...receivedByPeriod].map(([periodId, amount]) => ({ periodId, amount }))
          : receiptPlan(receipt.periodId, receivedByPeriod, numbers.receivedWithoutRecord ? numbers.total : numbers.toReceive),
      numbers,
    };
  });
  return { rules, rows, raw: new Map(contracts.map((contract) => [contract.id, contract])) };
}

// 실제 금액이 대신할 더미: 이름(괄호·띄어쓰기·대소문자 무시)이 같은 것, 없으면 이름을 안 정한 '미정' 더미 중에서
// 금액(부가세 포함 입금액)이 가장 가까운 것. 다른 기업 이름이 적힌 더미는 지우지 않는다.
const placeholderKey = (name: string) => name.normalize("NFC").replace(/\([^)]*\)/g, "").replace(/\s/g, "").toLowerCase();
export function sameNamePlaceholders<T extends { name: string }>(placeholders: T[], names: string[]): T[] {
  const keys = new Set(names.map(placeholderKey).filter(Boolean));
  return placeholders.filter((placeholder) => keys.has(placeholderKey(placeholder.name)));
}
export function pickPlaceholder<T extends { name: string; amount: bigint }>(
  placeholders: T[],
  total: number,
  names: string[],
): T | undefined {
  const same = sameNamePlaceholders(placeholders, names);
  const unnamed = placeholders.filter((placeholder) => /^(미정|더미|$)/.test(placeholderKey(placeholder.name)));
  return [...(same.length ? same : unnamed)].sort(
    (a, b) => Math.abs(Number(a.amount) - total) - Math.abs(Number(b.amount) - total),
  )[0];
}

export type ContractSave = ContractInput & {
  id?: string;
  name: string;
  memberCount: number | null;
  incomeLineId?: string | null;
  note: string | null;
  // 이은 DH 프로젝트(dh.past_projects.id). 새 행은 필수, 고칠 때 undefined면 그대로(null로 풀 수는 없다).
  pastProjectId?: string | null;
  // 입금 반기(비우면 규칙)·입금일. undefined면 그대로.
  receiptPeriodId?: string | null;
  // 이 계약에 이을 회계 행 전부. 빠진 행은 연결을 푼다. undefined면 그대로 둔다.
  ledgerIds?: string[];
};

export async function saveContract(periodId: string, input: ContractSave) {
  assertContractProject(!input.id, input.pastProjectId);
  return prisma.$transaction(async (tx) => {
    const data = {
      name: input.name,
      type: input.type,
      status: input.status,
      supplyAmount: BigInt(input.supplyAmount),
      contractDate: input.contractDate ? new Date(`${input.contractDate}T00:00:00Z`) : null,
      schedule: input.schedule,
      payoutMonth: input.payoutMonth,
      personal: input.personal,
      internal: input.internal,
      memberCount: input.memberCount,
      incomeLineId: input.incomeLineId,
      note: input.note,
      pastProjectId: input.pastProjectId,
      receiptPeriodId: input.receiptPeriodId,
      receivedOn:
        input.receivedOn === undefined ? undefined : input.receivedOn ? new Date(`${input.receivedOn}T00:00:00Z`) : null,
    };
    const id = input.id ?? `contract-${crypto.randomUUID()}`;
    if (input.pastProjectId) {
      await assertProjectExists(tx, input.pastProjectId);
      const taken = await tx.nutProjectContract.findFirst({
        where: { pastProjectId: input.pastProjectId, id: { not: id } },
        select: { name: true },
      });
      if (taken) throw new ApiError("BAD_REQUEST", `이 프로젝트에는 이미 금액('${taken.name}')이 있습니다.`);
    }
    const before = input.id
      ? await tx.nutProjectContract.findUnique({ where: { id }, select: { supplyAmount: true } })
      : null;
    const saved = input.id
      ? await tx.nutProjectContract.update({ where: { id }, data })
      : await tx.nutProjectContract.create({ data: { id, periodId, ...data } });
    // 실제 금액을 처음 적으면 같은 수입 줄(입금 반기·그룹)의 더미 프로젝트 하나를 지운다 — 같은 돈을 두 번 세지 않게.
    if (input.supplyAmount > 0 && !input.internal && input.status !== "cancelled" && !(before && before.supplyAmount > 0n)) {
      const project = saved.pastProjectId
        ? await tx.pastProject.findUnique({ where: { id: saved.pastProjectId }, select: { year: true, quarter: true, title: true, company: { select: { name: true } } } })
        : null;
      const quarter = contractQuarter(input.type, saved.periodId, project);
      const landing = receiptPeriod({ type: input.type, periodId: saved.periodId, receiptPeriodId: saved.receiptPeriodId }).periodId;
      const dummy = pickPlaceholder(
        await tx.nutIncomePlaceholder.findMany({
          where: { periodId: landing, groupName: incomeGroupName(quarter.year, quarter.quarter, input.type) },
        }),
        Math.round(input.supplyAmount * 1.1),
        [saved.name, ...(project ? [project.company.name, project.title] : [])],
      );
      if (dummy) await tx.nutIncomePlaceholder.delete({ where: { id: dummy.id } });
    }
    // 화면은 보고 있는 반기(periodId)의 거래만 고를 수 있어서 연결 풀기도 그 반기 안에서만 한다.
    // 다음 반기에 들어온 잔금은 다음 반기 프로젝트 탭('지난 반기 프로젝트에서 들어올 돈')에서 잇는다.
    if (input.ledgerIds) {
      await tx.nutLedgerEntry.updateMany({
        where: { contractId: id, periodId, id: { notIn: input.ledgerIds } },
        data: { contractId: null },
      });
      await tx.nutLedgerEntry.updateMany({
        where: { id: { in: input.ledgerIds }, periodId },
        data: { contractId: id },
      });
    }
    return saved.periodId;
  });
}

/**
 * 새 프로젝트와 이름(기업)이 같은 더미가 있으면 적어 둔 입금 예상액을 그 프로젝트의 공급가액으로 옮긴다.
 * 더미는 saveContract가 지운다(같은 트랜잭션). 이름이 안 맞으면 아무것도 하지 않는다 — 금액은 짐작하지 않는다.
 */
export async function adoptPlaceholder(pastProjectId: string, extra: { side: boolean; memberCount: number | null }): Promise<boolean> {
  const project = await prisma.pastProject.findUnique({
    where: { id: pastProjectId },
    select: { year: true, quarter: true, title: true, status: true, company: { select: { name: true } } },
  });
  // 법인화 전(개인 계약) 분기는 인당 금액으로 적어서 더미 금액을 그대로 옮길 수 없다.
  if (!project?.year || !project.quarter || personalByDefault(project.year, project.quarter)) return false;
  const type = extra.side ? "side" : contractTypeFor(project.quarter, null, "");
  const periodId = `${project.year}-${project.quarter <= 2 ? 1 : 2}h`;
  const dummy = sameNamePlaceholders(
    await prisma.nutIncomePlaceholder.findMany({
      where: {
        periodId: receiptPeriod({ type, periodId, receiptPeriodId: null }).periodId,
        groupName: incomeGroupName(project.year, project.quarter, type),
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    [project.company.name],
  )[0];
  if (!dummy || dummy.amount <= 0n) return false;
  await saveContract(periodId, {
    name: project.company.name,
    type,
    status: contractStatusFor(project.status),
    supplyAmount: Math.round(Number(dummy.amount) / 1.1),
    contractDate: null,
    schedule: [],
    payoutMonth: null,
    memberCount: extra.memberCount,
    note: null,
    personal: false,
    pastProjectId,
  });
  return true;
}

// 입금 반기 옮기기(프로젝트 탭에서 줄을 끌어 놓거나 '이번 반기로 옮기기'). target은 옮길 반기, null이면 규칙으로.
// 저장할 receipt_period_id를 돌려준다: 규칙과 같으면 null(직접 정한 값 없음).
// 다 받은 계약은 거래의 반기가 이기므로 옮길 수 없다. 계약 반기부터 그 뒤 어느 반기로든 옮긴다.
export function receiptTarget(
  contract: { type: ContractType; periodId: string; status: string; internal: boolean },
  hasReceipt: boolean,
  target: string | null,
): string | null {
  if (hasReceipt)
    throw new ApiError("BAD_REQUEST", "이은 입금 거래가 있어 입금 반기를 옮길 수 없습니다. 거래 연결을 먼저 푸세요.");
  if (contract.internal || contract.status === "cancelled")
    throw new ApiError("BAD_REQUEST", "내부 프로젝트나 취소한 프로젝트는 입금 반기가 없습니다.");
  const rule = receiptPeriod({ type: contract.type, periodId: contract.periodId, receiptPeriodId: null }).periodId;
  if (target === null || target === rule) return null;
  if (target < contract.periodId) throw new ApiError("BAD_REQUEST", "프로젝트 반기보다 앞으로는 옮길 수 없습니다.");
  return target;
}

// 프로젝트 탭의 입금 상태: 입금 완료(target 반기 + 입금일) / 입금 예정 분기(quarter — target은 그 분기의 반기). quarter가 없으면 반기만 정한다.
// 일부만 받은 계약은 남은 돈의 분기만 정할 수 있다(받은 돈은 받은 반기에 남는다).
// 입금일은 옮길 반기 안의 날짜여야 한다(부가세 과세기간이 입금 반기와 어긋나지 않게). null이면 지운다.
export async function moveReceipt(id: string, target: string | null, receivedOn: string | null, quarter: string | null = null) {
  const contract = await prisma.nutProjectContract.findUnique({ where: { id } });
  if (!contract) throw new ApiError("NOT_FOUND", "프로젝트 금액을 찾을 수 없습니다.");
  const receipts = await prisma.nutLedgerEntry.findMany({
    where: { contractId: id, income: { gt: 0 } },
    select: { periodId: true, income: true },
  });
  const input = toContractInput(contract);
  const received = receipts.reduce((sum, entry) => sum + Number(entry.income), 0);
  const lastReceived = receipts.map((entry) => entry.periodId).sort().at(-1);
  const partial =
    received > 0 && contractNumbers(input, await loadRules(), { received, paidOut: 0 }, periodEndOf(contract.periodId)).toReceive > 0;
  if (quarter) target = periodOfQuarter(quarter);
  if (partial && quarter && lastReceived && target! < lastReceived)
    throw new ApiError("BAD_REQUEST", "이미 받은 돈의 반기보다 앞으로는 옮길 수 없습니다.");
  const moved = receiptTarget(
    { type: input.type, periodId: contract.periodId, status: contract.status, internal: contract.internal },
    receipts.length > 0 && !(partial && quarter),
    target,
  );
  // 분기를 정했으면 규칙과 같은 반기라도 적어 둔다(유형을 바꿔 규칙이 달라져도 정한 분기가 남게).
  const receiptPeriodId = quarter ? target : moved;
  const landing = receiptPeriodId ?? receiptPeriod({ type: input.type, periodId: contract.periodId, receiptPeriodId: null }).periodId;
  if (receivedOn && !inPeriod(receivedOn, landing))
    throw new ApiError("BAD_REQUEST", `입금일은 입금 반기(${landing.replace("h", "")}) 안의 날짜여야 합니다.`);
  await prisma.nutProjectContract.update({
    where: { id },
    data: {
      receiptPeriodId,
      receiptQuarter: receivedOn ? null : quarter,
      receivedOn: receivedOn ? new Date(`${receivedOn}T00:00:00Z`) : null,
    },
  });
}

// 부가세·인건비·원천세가 나가는 분기를 따로 정한다. null이면 따라간다(partTiming), undefined면 그대로.
export async function setPartQuarters(
  id: string,
  parts: { vatQuarter?: string | null; payoutQuarter?: string | null; withholdingQuarter?: string | null },
) {
  const contract = await prisma.nutProjectContract.findUnique({ where: { id } });
  if (!contract) throw new ApiError("NOT_FOUND", "프로젝트 금액을 찾을 수 없습니다.");
  if (contract.internal || contract.personal || contract.status === "cancelled")
    throw new ApiError("BAD_REQUEST", "내부 프로젝트·개인 계약·취소한 프로젝트는 부가세와 인건비가 없습니다.");
  for (const quarter of [parts.vatQuarter, parts.payoutQuarter, parts.withholdingQuarter])
    if (quarter && periodOfQuarter(quarter) < contract.periodId)
      throw new ApiError("BAD_REQUEST", "프로젝트 반기보다 앞으로는 옮길 수 없습니다.");
  await prisma.nutProjectContract.update({ where: { id }, data: { vatQuarter: parts.vatQuarter, payoutQuarter: parts.payoutQuarter, withholdingQuarter: parts.withholdingQuarter } });
}

export async function deleteContract(id: string) {
  return prisma.$transaction(async (tx) => {
    await tx.nutLedgerEntry.updateMany({ where: { contractId: id }, data: { contractId: null } });
    return (await tx.nutProjectContract.delete({ where: { id } })).periodId;
  });
}

// 프로젝트 팀 지원비·기술 지원비 예산(예산안 설정에서 계산). 정규는 next-*, 방학은 summer-* 설정.
// 팀지원비 = 1인당 팀지원비 × 인원, 기술지원비 = 팀당 한 달 기술지원비 × 개월 수. 사이드 프로젝트는 기본 0원.
// 인원을 모르면 null(저장된 금액을 쓴다).
export function teamBudget(type: ContractType, memberCount: number | null, values: Map<string, number>) {
  if (type === "side") return { support: 0, technical: 0 };
  if (memberCount === null) return null;
  const prefix = type === "vacation" ? "summer" : "next";
  const value = (key: string) => values.get(`${prefix}-${key}`) ?? 0;
  return {
    support: Math.round(value("support-per-person") * memberCount),
    technical: Math.round(value("tech-per-month") * value("tech-months")),
  };
}

// 원천세 탭의 사업소득 지급액(세전). 손으로 적지 않고 회계 내역의 용역비 지급(인건비 항목 거래)에서 계산한다.
// 거래 금액은 팀원이 받은 돈(원천세를 뗀 돈)이라 세전으로 되돌린다: 그 프로젝트의 용역비 ÷ (용역비 − 원천세).
// 율은 지급한 달로 정한다(withholdingRateOn). 두 율에 걸쳐 준 계약은 계약 비율 대신 그 달의 율로 되돌린다.
// 프로젝트는 이은 계약, 없으면 내용 속 프로젝트 이름(하나만 맞을 때)으로 찾고, 못 찾으면 원천징수율로 되돌린다.
// 받는 사람은 내용 끝의 '(박지윤, 2)'에서 읽는다(간이지급명세서는 사람별). 같은 달·같은 사람·같은 프로젝트는 합쳐서 되돌린다
// — 한 프로젝트의 용역비를 다 주면 세전 합계가 그 용역비와 맞는다.
export function businessPayments(
  entries: Array<{ date: string; contractId: string | null; detail: string | null; expense: number }>,
  contracts: Array<{ id: string; name: string; payout: number; withholding: number }>,
  rules: Pick<ContractRules, "withholdingRate">,
) {
  const paying = contracts.filter((contract) => contract.payout > contract.withholding);
  const groups = new Map<string, { month: string; name: string; project?: string; net: number; ratio: number }>();
  for (const entry of entries) {
    if (entry.expense <= 0) continue;
    let contract = entry.contractId ? paying.find((item) => item.id === entry.contractId) : undefined;
    if (!contract) {
      const hits = paying.filter((item) => mentions(entry.detail, item.name));
      if (hits.length === 1) contract = hits[0];
    }
    const name = /\(([^,()]+?)(?:,\s*\d+)?\)\s*$/.exec(entry.detail ?? "")?.[1]?.trim() || entry.detail?.trim() || "이름 없음";
    const month = entry.date.slice(0, 7);
    const rate = withholdingRateOn(month, rules);
    const sameRate = contract && Math.abs((contract.withholding / contract.payout) * 100 - rate) < 0.05;
    const key = [month, name, contract?.id ?? ""].join("|");
    const group = groups.get(key) ?? {
      month,
      name,
      project: contract?.name,
      net: 0,
      ratio: contract && sameRate ? contract.payout / (contract.payout - contract.withholding) : 100 / (100 - rate),
    };
    group.net += entry.expense;
    groups.set(key, group);
  }
  const months = new Map<string, { paid: number; people: number; lines: Array<{ name: string; project?: string; paid: number; tax: number }> }>();
  for (const group of groups.values()) {
    const paid = Math.round(group.net * group.ratio);
    const row = months.get(group.month) ?? { paid: 0, people: 0, lines: [] };
    row.paid += paid;
    row.lines.push({ name: group.name, project: group.project, paid, tax: withholdingOf(paid, withholdingRateOn(group.month, rules)) });
    months.set(group.month, row);
  }
  for (const row of months.values()) row.people = new Set(row.lines.map((line) => line.name)).size;
  return months;
}
