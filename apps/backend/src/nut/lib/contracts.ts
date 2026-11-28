import { prisma } from "@/lib/prisma";
import { assertContractProject, assertProjectExists } from "./contractProjects";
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
// 2026 세제개편안이 소득세 3% → 2%(합계 2.2%)로 내리고 2027-01-01 이후 지급분부터 적용하자고 했다 —
// 국회 통과를 확인하면 rule:withholding-rate를 2.2로 바꾼다.
export type ContractRules = { share: Record<ContractType, number>; withholdingRate: number };
export const DEFAULT_RULES: ContractRules = { share: { regular: 100, vacation: 50, side: 25 }, withholdingRate: 3.3 };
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

export type InstallmentInput = { date: string; supply: number };
export type ContractInput = {
  type: ContractType;
  // 개인 계약(법인화 전, 26-3Q까지): 기업이 팀원 개인마다 인당 금액으로 계약하고 3.3%를 떼서 줬다.
  // 세금계산서·부가세가 없고, 원천징수는 기업이 이미 했다. 학회는 (금액 − 3.3%)의 절반을 팀원에게서 받았다.
  personal?: boolean;
  status: ContractStatus;
  supplyAmount: number;
  contractDate: string | null;
  schedule: InstallmentInput[];
  payoutMonth: string | null;
};

// 청구 일정. 비어 있으면 전액을 계약일(없으면 반기 말)에 청구한다고 본다.
// 세금계산서는 대가를 받기로 한 때(선입금이면 받은 때)에 발급하므로(부가가치세법 제15·17조) 일정의 날짜가 공급시기다.
export function installments(contract: ContractInput, periodEnd: string): InstallmentInput[] {
  return contract.schedule.length
    ? contract.schedule
    : [{ date: contract.contractDate ?? periodEnd, supply: contract.supplyAmount }];
}

// 계약 한 건의 숫자. received·paidOut은 이 계약에 이은 회계 행(수입·지출) 합계.
export function contractNumbers(
  contract: ContractInput,
  rules: ContractRules,
  linked: { received: number; paidOut: number },
  periodEnd: string,
) {
  const supply = contract.supplyAmount;
  const personal = Boolean(contract.personal);
  // 개인 계약은 부가세·용역비·원천세가 없고, 학회 통장에 들어오는 돈은 학회 몫뿐이다(total = 학회 몫).
  const vat = personal ? 0 : vatOf(supply);
  const share = personal ? 50 : rules.share[contract.type];
  const clubShare = personal ? personalClubShare(supply) : Math.round((supply * share) / 100);
  const total = personal ? clubShare : supply + vat;
  // 용역비(원천징수 대상 지급액)는 학회 몫을 뺀 나머지. 팀원은 3.3%를 뗀 돈을 받고, 뗀 돈은 세무서로 간다 —
  // 그래서 학회 통장에서 나가는 돈은 용역비 전액이다.
  const payout = personal ? 0 : supply - clubShare;
  const cancelled = contract.status === "cancelled";
  const outgoing = vat + payout;
  return {
    personal,
    supply,
    vat,
    total,
    share,
    clubShare,
    payout,
    withholding: withholdingOf(payout, rules.withholdingRate),
    payoutMonth: contract.payoutMonth ?? periodEnd.slice(0, 7),
    received: linked.received,
    paidOut: linked.paidOut,
    // 취소한 계약은 더 받을 돈·낼 돈이 없다(이미 오간 돈은 회계 내역에 그대로 있다).
    toReceive: cancelled ? 0 : Math.max(0, total - linked.received),
    toPay: cancelled ? 0 : Math.max(0, outgoing - linked.paidOut),
    // 개인 계약은 세금계산서를 안 끊었으니 부가세 청구 일정이 없다.
    installments: cancelled || personal
      ? []
      : installments(contract, periodEnd).map((row) => ({ ...row, vat: vatOf(row.supply) })),
  };
}

export type ContractNumbers = ReturnType<typeof contractNumbers>;

// 예상 잔액에 더할 계약 묶음: + 받을 돈(합계) − 낼 부가세 − 줄 용역비. 이미 이 계약으로 나간 돈은 빼고 센다.
// 부가세는 신고 기한(1·4·7·10월 25일)에 나가서 반기 말 통장에 남아 있을 수도 있지만 학회 돈이 아니다 —
// 예상 잔액은 '쓸 수 있는 돈'으로 보고 미리 뺀다.
export function projectContracts(rows: ContractNumbers[]) {
  const sum = (pick: (row: ContractNumbers) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const live = (row: ContractNumbers) => row.toReceive > 0 || row.toPay > 0;
  return {
    toReceive: sum((row) => row.toReceive),
    vat: sum((row) => (live(row) ? row.vat : 0)),
    payout: sum((row) => (live(row) ? row.payout : 0)),
    paidOut: sum((row) => (live(row) ? row.paidOut : 0)),
    toPay: sum((row) => row.toPay),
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
}): ContractInput {
  return {
    personal: row.personal,
    type: (CONTRACT_TYPES as readonly string[]).includes(row.type) ? (row.type as ContractType) : "regular",
    status: (CONTRACT_STATUSES as readonly string[]).includes(row.status) ? (row.status as ContractStatus) : "planned",
    supplyAmount: Number(row.supplyAmount),
    contractDate: row.contractDate ? dateOnly(row.contractDate) : null,
    schedule: Array.isArray(row.schedule) ? (row.schedule as InstallmentInput[]) : [],
    payoutMonth: row.payoutMonth,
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

// 모든 반기의 계약(세금 탭은 회계연도·과세기간 단위라 반기를 가로지른다).
export async function allContractNumbers() {
  const [contracts, periods, rules] = await Promise.all([
    prisma.nutProjectContract.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.nutFinancePeriod.findMany({ select: { id: true, periodEnd: true } }),
    loadRules(),
  ]);
  const ends = new Map(periods.map((period) => [period.id, dateOnly(period.periodEnd)]));
  const linked = linkedSums(
    await prisma.nutLedgerEntry.findMany({
      where: { contractId: { in: contracts.map((contract) => contract.id) } },
      select: { contractId: true, income: true, expense: true },
    }),
  );
  return {
    rules,
    rows: contracts.map((contract) => ({
      name: contract.name,
      ...contractNumbers(
        toContractInput(contract),
        rules,
        linked.get(contract.id) ?? { received: 0, paidOut: 0 },
        ends.get(contract.periodId) ?? dateOnly(new Date()),
      ),
    })),
  };
}

export type ContractSave = ContractInput & {
  id?: string;
  name: string;
  memberCount: number | null;
  incomeLineId: string | null;
  note: string | null;
  // 이은 DH 프로젝트(dh.past_projects.id). 새 행은 필수, 고칠 때 undefined면 그대로(null로 풀 수는 없다).
  pastProjectId?: string | null;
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
      memberCount: input.memberCount,
      incomeLineId: input.incomeLineId,
      note: input.note,
      pastProjectId: input.pastProjectId,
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
    const saved = input.id
      ? await tx.nutProjectContract.update({ where: { id }, data })
      : await tx.nutProjectContract.create({ data: { id, periodId, ...data } });
    // ponytail: 화면은 계약과 같은 반기의 거래만 고를 수 있어서 연결 풀기도 같은 반기 안에서만 한다.
    // 잔금이 다음 반기에 들어오는 경우까지 이으려면 거래 내역 쪽에서 계약을 고르는 칸을 더한다.
    if (input.ledgerIds) {
      await tx.nutLedgerEntry.updateMany({
        where: { contractId: id, periodId: saved.periodId, id: { notIn: input.ledgerIds } },
        data: { contractId: null },
      });
      await tx.nutLedgerEntry.updateMany({
        where: { id: { in: input.ledgerIds }, periodId: saved.periodId },
        data: { contractId: id },
      });
    }
    return saved.periodId;
  });
}

export async function deleteContract(id: string) {
  return prisma.$transaction(async (tx) => {
    await tx.nutLedgerEntry.updateMany({ where: { contractId: id }, data: { contractId: null } });
    return (await tx.nutProjectContract.delete({ where: { id } })).periodId;
  });
}
