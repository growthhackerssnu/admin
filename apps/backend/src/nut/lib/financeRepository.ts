import { versioned } from "@/lib/versionedCache";
import { Prisma, type NutLedgerType, type PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { normalizeName } from "@/portal/lib/normalize";
import { directoryIdForPage, directoryPeople, findPersonId, personFields, resolvePerson, type PersonView } from "./people";
import { toPayMethod, type PayMethod } from "./payMethod";
import {
  addPlaceholders,
  contractBook,
  type PartTiming,
  numbersIn,
  partsIn,
  groupQuarter,
  incomeGroups,
  mergeIncomeLines,
  payrollGroupsFor,
  periodPayout,
  projectLineSpend,
  periodVat,
  placeholderLines,
  projectContracts,
  teamBudget,
  toContractInput,
} from "./contracts";
import { projectThumbnails } from "@/hr/lib/whitepapers";
import { assertProjectExists, assertTeamProject } from "./contractProjects";
import { ApiError } from "./errors";
import { loadOperatingCohort } from "@/pr/site";

type DbClient = PrismaClient | Prisma.TransactionClient;

// 화면을 보는 사람. 청구서 계좌번호는 수정 권한자(총무·admin)와 본인에게만 보인다.
export type FinanceViewer = { memberId: string; canEdit: boolean };

// 요청한 반기가 없으면 오늘이 속한 반기, 그것도 없으면 가장 최근 반기.
export async function resolvePeriodId(requested?: string | null, db: DbClient = prisma) {
  if (requested) {
    const found = await db.nutFinancePeriod.findUnique({ where: { id: requested }, select: { id: true } });
    if (!found) throw new ApiError("NOT_FOUND", `반기 '${requested}'를 찾을 수 없습니다.`);
    return found.id;
  }
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const current = await db.nutFinancePeriod.findFirst({
    where: { periodStart: { lte: today }, periodEnd: { gte: today } },
    select: { id: true },
  });
  if (current) return current.id;
  const latest = await db.nutFinancePeriod.findFirst({ orderBy: { periodStart: "desc" }, select: { id: true } });
  if (!latest) throw new Error("NUT 반기가 하나도 없습니다.");
  return latest.id;
}

// 그 날짜가 든 반기(없으면 오늘 기준). 청구서를 처음 어느 예산으로 볼지 정할 때 쓴다.
// 반기 예산은 날짜로 딱 잘리지 않는다: 지난 반기 예산으로 이번 반기에 쓴 돈은 청구서·거래에서 예산(반기)을 바꾼다.
export async function periodIdOn(date: string, db: DbClient = prisma) {
  const day = new Date(`${date}T00:00:00Z`);
  const found = await db.nutFinancePeriod.findFirst({
    where: { periodStart: { lte: day }, periodEnd: { gte: day } },
    select: { id: true },
  });
  return found?.id ?? resolvePeriodId(null, db);
}

// 화면(재무 현황 등)을 열 때 기본 반기: 지금 운영팀 임기(운영 기수)의 반기. 기수 단위 alumni 전환으로
// 운영 기수가 넘어가면 기본 반기도 넘어간다. 그 기수의 반기가 아직 없으면 resolvePeriodId(오늘 기준).
// Slack 청구서처럼 사용 날짜로 반기를 정해야 하는 곳은 periodIdOn을 쓴다.
export async function termPeriodId(db: DbClient = prisma) {
  const term = await db.nutFinancePeriod.findFirst({
    where: { operatingCohort: await loadOperatingCohort(db) },
    orderBy: { periodStart: "desc" },
    select: { id: true },
  });
  return term?.id ?? resolvePeriodId(null, db);
}

// 지난 반기 거래의 (구분·항목·내용) 묶음, 최근 것부터 3000개. Prisma의 distinct는 다 받은 뒤 걸러 내므로 SQL로 묶고,
// 장부가 바뀌었을 때만 다시 받는다(egress 절약).
function readCategoryHints(db: DbClient, periodId: string) {
  return versioned(
    `nut:category-hints:${periodId}`,
    async () =>
      (await db.$queryRaw<{ v: string | null }[]>`
        SELECT md5(string_agg(md5(ROW(e.type, e.bucket, e.detail, e.transaction_date)::text), '' ORDER BY e.id)) AS v
        FROM nut.ledger_entries e WHERE e.period_id <> ${periodId}`)[0]?.v ?? "",
    () => db.$queryRaw<{ type: NutLedgerType; bucket: string; detail: string }[]>`
      SELECT e.type::text AS type, e.bucket, e.detail FROM nut.ledger_entries e WHERE e.period_id <> ${periodId}
      GROUP BY e.type, e.bucket, e.detail ORDER BY max(e.transaction_date) DESC LIMIT 3000`,
  );
}

const toNumber = (value: bigint | number | null | undefined) =>
  Number(value ?? 0);
const dateOnly = (value: Date) => value.toISOString().slice(0, 10);
const legacyFormulaExpressions: Record<string, string> = {
  slack:
    "round(8.75 * 1500 * (cohort-19 * 4.5 + cohort-20 * 3) / 10000) * 10000",
  summerSupport: "80000 * summer-participants",
  summerTech: "260000 * summer-teams + 100000",
  nextSupport: "130000 * next-participants",
  nextTech: "450000 * next-teams",
  hrSupport: "30000 * (hr-19 * 2 + hr-20)",
  prSupport: "30000 * (pr-19 * 2 + pr-20)",
  businessSupport: "30000 * (business-19 * 2 + business-20)",
};

type FormulaToken =
  | { type: "number"; value: number }
  | { type: "identifier"; value: string }
  | { type: "operator"; value: "+" | "-" | "*" | "/" }
  | { type: "punctuation"; value: "(" | ")" | "," };

function tokenizeFormula(expression: string): FormulaToken[] {
  if (expression.length > 500)
    throw new Error("산출식은 500자 이내로 작성해야 합니다.");
  const tokens: FormulaToken[] = [];
  let index = 0;
  while (index < expression.length) {
    const char = expression[index];
    if (!char || /\s/.test(char)) {
      index += 1;
      continue;
    }
    if (/[0-9.]/.test(char)) {
      const match = expression.slice(index).match(/^\d+(?:\.\d+)?/);
      if (!match) throw new Error("산출식의 숫자를 읽을 수 없습니다.");
      tokens.push({ type: "number", value: Number(match[0]) });
      index += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = expression.slice(index).match(/^[A-Za-z][A-Za-z0-9_-]*/);
      if (!match) throw new Error("산출식의 변수명을 읽을 수 없습니다.");
      tokens.push({ type: "identifier", value: match[0] });
      index += match[0].length;
      continue;
    }
    if (char === "+" || char === "-" || char === "*" || char === "/") {
      tokens.push({ type: "operator", value: char });
      index += 1;
      continue;
    }
    if (char === "(" || char === ")" || char === ",") {
      tokens.push({ type: "punctuation", value: char });
      index += 1;
      continue;
    }
    throw new Error(`산출식에 사용할 수 없는 문자입니다: ${char}`);
  }
  if (!tokens.length) throw new Error("산출식을 입력하세요.");
  return tokens;
}

export function evaluateFormula(
  expression: string,
  values: Map<string, number>,
  roundResult = true,
) {
  const tokens = tokenizeFormula(expression);
  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];
  const expectPunctuation = (value: "(" | ")" | ",") => {
    const token = take();
    if (!token || token.type !== "punctuation" || token.value !== value) {
      throw new Error(`산출식에 '${value}'가 필요합니다.`);
    }
  };
  const parseExpression = (): number => {
    let value = parseTerm();
    while (true) {
      const token = peek();
      if (
        !token ||
        token.type !== "operator" ||
        (token.value !== "+" && token.value !== "-")
      )
        break;
      take();
      const right = parseTerm();
      value = token.value === "+" ? value + right : value - right;
    }
    return value;
  };
  const parseTerm = (): number => {
    let value = parseUnary();
    while (true) {
      const token = peek();
      if (
        !token ||
        token.type !== "operator" ||
        (token.value !== "*" && token.value !== "/")
      )
        break;
      take();
      const right = parseUnary();
      if (token.value === "/" && right === 0)
        throw new Error("산출식에서 0으로 나눌 수 없습니다.");
      value = token.value === "*" ? value * right : value / right;
    }
    return value;
  };
  const parseUnary = (): number => {
    const token = peek();
    if (
      token?.type === "operator" &&
      (token.value === "+" || token.value === "-")
    ) {
      take();
      const value = parseUnary();
      return token.value === "-" ? -value : value;
    }
    return parsePrimary();
  };
  const parsePrimary = (): number => {
    const token = take();
    if (!token) throw new Error("산출식이 끝나기 전에 값이 부족합니다.");
    if (token.type === "number") return token.value;
    if (token.type === "punctuation" && token.value === "(") {
      const value = parseExpression();
      expectPunctuation(")");
      return value;
    }
    if (token.type !== "identifier")
      throw new Error("산출식에 변수 또는 숫자가 필요합니다.");
    if (peek()?.type === "punctuation" && peek()?.value === "(") {
      take();
      const args: number[] = [];
      if (!(peek()?.type === "punctuation" && peek()?.value === ")")) {
        args.push(parseExpression());
        while (peek()?.type === "punctuation" && peek()?.value === ",") {
          take();
          args.push(parseExpression());
        }
      }
      expectPunctuation(")");
      const onlyArg = args[0];
      if (token.value === "round" && args.length === 1 && onlyArg !== undefined)
        return Math.round(onlyArg);
      if (token.value === "floor" && args.length === 1 && onlyArg !== undefined)
        return Math.floor(onlyArg);
      if (token.value === "ceil" && args.length === 1 && onlyArg !== undefined)
        return Math.ceil(onlyArg);
      if (token.value === "abs" && args.length === 1 && onlyArg !== undefined)
        return Math.abs(onlyArg);
      if (token.value === "min" && args.length > 0) return Math.min(...args);
      if (token.value === "max" && args.length > 0) return Math.max(...args);
      throw new Error(`지원하지 않는 산출식 함수입니다: ${token.value}`);
    }
    const value = values.get(token.value);
    if (value === undefined)
      throw new Error(`환경설정 변수 '${token.value}'를 찾을 수 없습니다.`);
    return value;
  };
  const result = parseExpression();
  if (index !== tokens.length || !Number.isFinite(result))
    throw new Error("산출식을 해석할 수 없습니다.");
  return roundResult ? Math.round(result) : result;
}

function formulaExpressionFor(
  formulaExpression: string | null,
  formulaKey: string | null,
) {
  return (
    formulaExpression ??
    (formulaKey ? (legacyFormulaExpressions[formulaKey] ?? null) : null)
  );
}

function formulaUsesParameter(expression: string | null, id: string) {
  if (!expression) return false;
  return tokenizeFormula(expression).some(
    (token) => token.type === "identifier" && token.value === id,
  );
}

// 계산식 오류(없는 설정 이름·문법). 화면에 그대로 보여줄 메시지라 400으로 돌려준다.
export class FormulaError extends Error {}

// 저장 전에 계산식을 확인한다. 없는 이름은 한 번에 모두 알려준다.
export function checkFormula(expression: string, values: Map<string, number>) {
  try {
    const tokens = tokenizeFormula(expression);
    const isCall = (index: number) => {
      const next = tokens[index + 1];
      return next?.type === "punctuation" && next.value === "(";
    };
    const unknown = [
      ...new Set(
        tokens.flatMap((token, index) =>
          token.type === "identifier" && !isCall(index) && !values.has(token.value) ? [token.value] : [],
        ),
      ),
    ];
    if (unknown.length)
      throw new FormulaError(
        `설정에 없는 이름이 있습니다: ${unknown.join(", ")}. '설정' 탭에 있는 기준만 쓸 수 있습니다.`,
      );
    evaluateFormula(expression, values);
  } catch (error) {
    if (error instanceof FormulaError) throw error;
    throw new FormulaError(error instanceof Error ? error.message : "계산식을 해석할 수 없습니다.");
  }
}

// 상위 항목(대분류·중분류)을 종료하면 그 아래 항목도 모두 종료로 본다.
// 하위 항목 자신의 표시는 덮어쓰지 않는다 — 상위 종료를 풀면 원래대로 돌아간다.
export function closedByAncestor(nodes: Array<{ id: string; parentId: string | null; closed: boolean }>) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const result = new Set<string>();
  for (const node of nodes) {
    for (let parent = byId.get(node.parentId ?? ""); parent; parent = byId.get(parent.parentId ?? "")) {
      if (parent.closed) {
        result.add(node.id);
        break;
      }
    }
  }
  return result;
}

type NodeSnapshot = {
  id: string;
  name: string;
  parentId: string | null;
  level: "major" | "middle" | "minor";
  kind: "income" | "expense" | "tax";
  taxClass:
    | "non_taxable_gain"
    | "taxable_gain"
    | "tax_deductible_expense"
    | "non_tax_deductible_expense"
    | "tax";
  budget: number;
  spent: number;
  sortOrder: number;
  formula: string | null;
  formulaKey: string | null;
  formulaExpression: string | null;
  note: string | null;
  active: boolean;
  billing: Billing;
};

// 언제 내는 돈인지. 연간 구독(CreatorLink·노션 등)이나 계절 단체복(반팔티·후리스)은 한쪽 반기에만 예산이 잡힌다.
// once는 그 반기에만 쓰는 일회성 비용(법인화 비용 등)이라 새 반기로 복사하지 않는다.
export type Billing = "every" | "spring" | "fall" | "once";
export const BILLINGS: Billing[] = ["every", "spring", "fall", "once"];
type Season = "spring" | "fall";

// 1~6월에 시작하는 반기는 봄·여름(상반기), 7~12월은 가을·겨울(하반기).
export function periodSeason(periodStart: Date): Season {
  return periodStart.getUTCMonth() < 6 ? "spring" : "fall";
}

export function billedIn(billing: string, season: Season) {
  return billing !== "spring" && billing !== "fall" ? true : billing === season;
}

const toBilling = (value: string): Billing => (BILLINGS.includes(value as Billing) ? (value as Billing) : "every");

// 시트처럼 직접 입력하지 않고 다른 값으로 계산되는 기준. 산출식에서 이름 그대로 쓸 수 있다.
// ponytail: 팀 구성이 바뀌면(예: 교육팀 추가) 여기 합계식을 고친다.
// 운영 기수(senior, 2026-2라면 19기)와 신입 기수(junior, 20기). 이름의 {senior}/{junior}는 fillCohort가 바꾼다.
export const DERIVED_PARAMETERS = [
  { id: "cohort-senior", label: "{senior}기 총원", unit: "명", category: "인원", expression: "business-senior + hr-senior + pr-senior" },
  { id: "cohort-junior", label: "{junior}기 총원", unit: "명", category: "인원", expression: "business-junior + hr-junior + pr-junior" },
  { id: "summer-participants", label: "방학 프로젝트 참여 인원", unit: "명", category: "방학 프로젝트", expression: "cohort-senior - summer-interns" },
  { id: "next-participants", label: "정규 프로젝트 참여 인원", unit: "명", category: "정규 프로젝트", expression: "cohort-senior + cohort-junior" },
] as const;

export function fillCohort(text: string, operatingCohort: number) {
  return text.replaceAll("{senior}", String(operatingCohort)).replaceAll("{junior}", String(operatingCohort + 1));
}

// 새 반기로 복사할 때 항목 이름의 기수·학기를 한 칸 민다: "19기"→"20기", "26-S"→"26-W", "26-2"→"27-1".
// 분기 표기("26-3Q", "26-3Q, 4Q")는 반기만큼(두 분기) 민다: 26-3Q → 27-1Q, "26-3Q, 4Q" → "27-1Q, 2Q".
const shiftHalf = (year: number, quarter: number) => (quarter > 2 ? [year + 1, quarter - 2] : [year, quarter + 2]);
const yy = (year: number) => String(year % 100).padStart(2, "0");

export function advanceNames(name: string) {
  return name
    .replace(/(\d+)기/g, (_, cohort: string) => `${Number(cohort) + 1}기`)
    .replace(/\b(\d{2})-([1-4]) ?Q((?:\s*,\s*[1-4] ?Q)*)/g, (_, year: string, quarter: string, rest: string) => {
      const [y, q] = shiftHalf(Number(year), Number(quarter));
      const more = [...rest.matchAll(/[1-4]/g)].map((m) => `${shiftHalf(Number(year), Number(m[0]))[1]}Q`);
      return [`${yy(y!)}-${q}Q`, ...more].join(", ");
    })
    .replace(/\b(\d{2})-([12SW])\b/g, (_, year: string, term: string) => {
      const y = Number(year);
      const next = { "1": [y, "2"], "2": [y + 1, "1"], S: [y, "W"], W: [y + 1, "S"] }[term] as [number, string];
      return `${String(next[0]).padStart(2, "0")}-${next[1]}`;
    });
}

// 지출 항목 이름은 분기(Q)로 통일한다: 예전 학기 표기 "26-1"(1학기=2Q)·"26-S"(여름=3Q)·"26-2"(2학기=4Q)·"26-W"(겨울=다음 해 1Q).
// 수입 계획의 프로젝트 줄('26-2 정규 프로젝트')은 계약·거래 분류 이름과 묶여 있어 그대로 둔다(incomeGroupName).
export function toQuarterTerms(name: string) {
  return name.replace(/\b(\d{2})-([12SW])\b/g, (_, year: string, term: string) =>
    term === "W" ? `${yy(Number(year) + 1)}-1Q` : `${year}-${{ "1": 2, S: 3, "2": 4 }[term as "1" | "S" | "2"]}Q`,
  );
}

// 수입 계획의 벌금 줄 이름: 그 반기(임기)의 두 쿼터 출석 벌금. 2026-2h(19기) → "26-3Q, 4Q 벌금 총계", 2027-1h(20기) → "27-1Q, 2Q 벌금 총계".
export function finesLineName(periodId: string) {
  const year = yy(Number(periodId.slice(0, 4)));
  return periodId.endsWith("1h") ? `${year}-1Q, 2Q 벌금 총계` : `${year}-3Q, 4Q 벌금 총계`;
}

// 입력 기준 + 계산 기준. 계산 기준은 위 순서대로 앞의 값을 쓸 수 있다.
// 입력 기준이 빠져 있으면(새 반기 준비 중 등) 그 계산 기준은 건너뛴다.
export function parameterValues(parameters: Array<{ id: string; value: number }>) {
  const values = new Map(parameters.map((parameter) => [parameter.id, parameter.value]));
  for (const derived of DERIVED_PARAMETERS) {
    try {
      values.set(derived.id, evaluateFormula(derived.expression, values, false));
    } catch {
      // 필요한 입력 기준이 없다.
    }
  }
  return values;
}

// amount는 항목 자체의 금액(직접 입력 또는 산출식), budget은 이번 반기에 잡히는 예산(결제 시기가 아니면 0)과 하위 합계.
function calculateNodes(
  nodes: NodeSnapshot[],
  parameters: Array<{ id: string; value: number }>,
  season: Season,
) {
  const values = parameterValues(parameters);
  const calculated = nodes.map((node) => {
    const formulaExpression = formulaExpressionFor(
      node.formulaExpression,
      node.formulaKey,
    );
    const amount = formulaExpression ? evaluateFormula(formulaExpression, values) : node.budget;
    const offSeason = !billedIn(node.billing, season);
    return {
      ...node,
      formulaExpression,
      amount,
      offSeason,
      budget: offSeason ? 0 : amount,
    };
  });
  const byParent = new Map<string | null, NodeSnapshot[]>();
  calculated.forEach((node) =>
    byParent.set(node.parentId, [...(byParent.get(node.parentId) ?? []), node]),
  );
  const rollup = (node: NodeSnapshot): { budget: number; spent: number } => {
    const children = byParent.get(node.id) ?? [];
    if (!children.length) return { budget: node.budget, spent: node.spent };
    return children.reduce(
      (total, child) => {
        const childTotal = rollup(child);
        return {
          budget: total.budget + childTotal.budget,
          spent: total.spent + childTotal.spent,
        };
      },
      { budget: 0, spent: 0 },
    );
  };
  return calculated.map((node) => {
    const total = rollup(node);
    return {
      ...node,
      budget: total.budget,
      spent: total.spent,
      remaining: total.budget - total.spent,
      variance: total.spent - total.budget,
    };
  });
}

function serializeNode(node: ReturnType<typeof calculateNodes>[number]) {
  return {
    id: node.id,
    name: node.name,
    parentId: node.parentId,
    level: node.level,
    kind: node.kind,
    taxClass: node.taxClass,
    budget: node.budget,
    spent: node.spent,
    actual: node.spent,
    remaining: node.remaining,
    variance: node.variance,
    order: node.sortOrder,
    amount: node.amount,
    billing: node.billing,
    offSeason: node.offSeason,
    formula: node.formula ?? undefined,
    formulaKey: node.formulaKey ?? undefined,
    formulaExpression: node.formulaExpression ?? undefined,
    note: node.note ?? undefined,
  };
}

// 팀별 지원비: 회계 행 중 팀이 지정된 것(teamId)을 팀별로 모은다. 그래서 거래 내역과 늘 같다.
// 항목 이름에 '기술'이 있으면 기술지원비, 아니면 (팀)지원비. 잔액은 날짜순 누적.
function accountingView(
  summaries: Array<Awaited<ReturnType<typeof prisma.nutAccountingSummary.findMany>>[number] & { computedBudget?: boolean }>,
  ledger: Awaited<ReturnType<typeof prisma.nutLedgerEntry.findMany>>,
  nodeNames: Map<string, string>,
  people: Map<string, PersonView>,
) {
  const byId = new Map(summaries.map((summary) => [summary.id, summary]));
  const used = new Map<string, number>();
  const count = new Map<string, number>();
  const tagged = ledger
    .filter((entry) => entry.teamId && byId.has(entry.teamId))
    .sort((a, b) => a.transactionDate.getTime() - b.transactionDate.getTime() || a.id.localeCompare(b.id));
  const accountingDetails = tagged.map((entry) => {
    const team = byId.get(entry.teamId!)!;
    // 항목 이름은 이은 항목의 지금 이름으로 본다(이름을 바꿔도 기술/지원 구분이 따라간다).
    const bucket = bucketView(entry, nodeNames).bucket;
    const category = team.scope === "project" && bucket.includes("기술") ? "technical" : "support";
    const key = `${team.id}|${category}`;
    const spent = (used.get(key) ?? 0) + toNumber(entry.expense) - toNumber(entry.income);
    used.set(key, spent);
    count.set(team.id, (count.get(team.id) ?? 0) + 1);
    const budget = toNumber(category === "support" ? team.supportBudget : team.technicalBudget);
    return {
      id: entry.id,
      teamId: team.id,
      scope: team.scope,
      owner: team.name,
      category,
      date: dateOnly(entry.transactionDate),
      detail: entry.detail,
      amount: toNumber(entry.expense) - toNumber(entry.income),
      balance: budget - spent,
      claimant: personFields(people, entry.claimantId, entry.claimantName).name,
    };
  });
  const accountingSummaries = summaries.map((summary) => ({
    id: summary.id,
    scope: summary.scope,
    term: summary.term,
    name: summary.name,
    supportBudget: toNumber(summary.supportBudget),
    supportSpent: used.get(`${summary.id}|support`) ?? 0,
    technicalBudget: toNumber(summary.technicalBudget),
    technicalSpent: used.get(`${summary.id}|technical`) ?? 0,
    entryCount: count.get(summary.id) ?? 0,
    note: summary.note ?? undefined,
    pastProjectId: summary.pastProjectId ?? undefined,
    // 예산안에서 온 예산인지(프로젝트 팀은 편집 칸의 '자동 계산', 운영팀은 예산안 항목 그대로).
    budgetAuto: Boolean(summary.computedBudget),
  }));
  return { accountingDetails, accountingSummaries };
}

// ---------- 예산 항목 연결 ----------
// 지출 거래·청구서는 예산 항목을 id(budgetNodeId)로 잇는다. 그래서 항목 이름을 바꿔도 집계가 끊기지 않는다.
// bucket(이름)은 기록 당시 이름으로 남긴다. id가 없는 행(같은 이름이 여럿이거나 맞는 항목이 없던 행)만 예전처럼 이름으로 센다.

type NodeRef = { id: string; name: string };

// 이름 비교 키: 공백·대소문자·유니코드 정규화(NFC) 차이를 무시한다. 마이그레이션 20261204120000의 채우기 규칙과 같다.
const bucketKey = (name: string) => name.normalize("NFC").replace(/\s/g, "").toLowerCase();

// 이름으로 항목 찾기: 정확히 같은 이름 → 공백 등을 무시한 이름. 그 반기에 하나뿐일 때만 — 여럿이면 어느 쪽인지 모른다.
export function matchBudgetNode<T extends NodeRef>(nodes: T[], name: string): T | undefined {
  const exact = nodes.filter((node) => node.name === name);
  const found = exact.length ? exact : nodes.filter((node) => bucketKey(node.name) === bucketKey(name));
  return found.length === 1 ? found[0] : undefined;
}

// 항목별 실제 지출과 지출 건수. id로 이은 행은 그 항목에만, id 없는 행은 같은 이름의 항목에 센다.
export function spendingByNode(
  nodes: NodeRef[],
  ledger: Array<{ budgetNodeId: string | null; bucket: string; expense: bigint | number }>,
) {
  const linked = new Map<string, { spent: number; paidCount: number }>();
  const named = new Map<string, { spent: number; paidCount: number }>();
  for (const entry of ledger) {
    const map = entry.budgetNodeId ? linked : named;
    const key = entry.budgetNodeId ?? entry.bucket;
    const total = map.get(key) ?? { spent: 0, paidCount: 0 };
    const expense = toNumber(entry.expense);
    map.set(key, { spent: total.spent + expense, paidCount: total.paidCount + (expense > 0 ? 1 : 0) });
  }
  return new Map(
    nodes.map((node) => {
      const byId = linked.get(node.id);
      const byName = named.get(node.name);
      return [
        node.id,
        {
          spent: (byId?.spent ?? 0) + (byName?.spent ?? 0),
          paidCount: (byId?.paidCount ?? 0) + (byName?.paidCount ?? 0),
        },
      ];
    }),
  );
}

// 화면에 보일 항목 이름: 이은 항목의 지금 이름. 기록 당시 이름과 다르면 bucketRecorded로 같이 준다(툴팁).
// 서비스 지출의 국내·해외 추정: 이름에 해외 서비스가 있거나, 기술 지원비인데 국내 업체가 아니면 해외.
const FOREIGN = /slack|슬랙|openai|claude|클로드|gemini|runpod|google|구글|g-suite|linkedin|링크드인|sales\s*nav|세일즈\s*[내네]비|jev|notion|figma|aws|vercel/i;
const DOMESTIC = /티로|tiro/i;
// 국내·해외를 나누는 서비스 지출 항목(표준손익계산서 105/106). 항목을 정하기 전(미분류)에도 고를 수 있다.
export const SERVICE_BUCKET = /G-SUITE|Slack|기술 지원비|수주 진행/i;
export const isServiceExpense = (type: string, bucket: string) =>
  type === "expense" && (SERVICE_BUCKET.test(bucket) || bucket === "미분류");

export function guessOverseas(detail: string, bucket: string): boolean {
  return FOREIGN.test(detail) || FOREIGN.test(bucket) || (/기술 지원비/.test(bucket) && !DOMESTIC.test(detail));
}

function bucketView(row: { budgetNodeId: string | null; bucket: string }, names: Map<string, string>) {
  const current = (row.budgetNodeId && names.get(row.budgetNodeId)) || row.bucket;
  return {
    bucket: current,
    bucketRecorded: current === row.bucket ? undefined : row.bucket,
    budgetNodeId: row.budgetNodeId ?? undefined,
  };
}

// 다른 화면(세금 등)용: 행의 bucket을 이은 항목의 지금 이름으로 바꾼다.
export async function withCurrentBucket<T extends { budgetNodeId: string | null; bucket: string }>(
  rows: T[],
  db: DbClient = prisma,
) {
  const ids = [...new Set(rows.flatMap((row) => (row.budgetNodeId ? [row.budgetNodeId] : [])))];
  if (!ids.length) return rows;
  const nodes = await db.nutBudgetNode.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const names = new Map(nodes.map((node) => [node.id, node.name]));
  return rows.map((row) => ({ ...row, bucket: bucketView(row, names).bucket }));
}

// 거래·청구서에 쓸 예산 항목. id를 주면 같은 반기의 항목인지 확인하고 지금 이름을 쓴다.
// 이름만 주면(가져오기·Slack·예전 화면) 같은 반기에서 이름으로 찾고, 못 찾으면 이름만 남긴다(id 없음 → 이름 집계).
// 수입 거래는 수입 계획 줄 이름이라 항목에 잇지 않는다.
async function resolveBudgetNode(
  db: DbClient,
  periodId: string,
  input: { type: "income" | "expense"; bucket?: string; budgetNodeId?: string | null },
) {
  const bucket = input.bucket ?? "";
  if (input.type === "income") return { bucket, budgetNodeId: null, node: undefined };
  if (input.budgetNodeId) {
    const node = await db.nutBudgetNode.findUnique({ where: { id: input.budgetNodeId } });
    if (!node || !node.active || node.periodId !== periodId)
      throw new ClaimStateError("같은 반기의 예산 항목만 고를 수 있습니다. 새로고침 후 다시 고르세요.");
    return { bucket: node.name, budgetNodeId: node.id, node };
  }
  const nodes = await db.nutBudgetNode.findMany({ where: { periodId, active: true } });
  const node = matchBudgetNode(nodes, bucket);
  return { bucket, budgetNodeId: node?.id ?? null, node };
}

// 아직 못 이은 지출 거래·청구서를 지금 항목 이름으로 다시 찾아 잇는다(마이그레이션 채우기와 같은 규칙).
// 항목 이름을 바꾸거나 지우기 전에 불러, 예전 이름으로만 이어지던 행이 끊기지 않게 한다.
async function linkByName(tx: Prisma.TransactionClient, periodId: string) {
  const [nodes, entries, claims] = await Promise.all([
    tx.nutBudgetNode.findMany({ where: { periodId, active: true }, select: { id: true, name: true } }),
    tx.nutLedgerEntry.findMany({ where: { periodId, type: "expense", budgetNodeId: null }, select: { id: true, bucket: true } }),
    tx.nutClaim.findMany({ where: { periodId, budgetNodeId: null }, select: { id: true, bucket: true } }),
  ]);
  const groups = (rows: Array<{ id: string; bucket: string }>) => {
    const byNode = new Map<string, string[]>();
    rows.forEach((row) => {
      const node = matchBudgetNode(nodes, row.bucket);
      if (node) byNode.set(node.id, [...(byNode.get(node.id) ?? []), row.id]);
    });
    return [...byNode];
  };
  await Promise.all([
    ...groups(entries).map(([budgetNodeId, ids]) =>
      tx.nutLedgerEntry.updateMany({ where: { id: { in: ids } }, data: { budgetNodeId } }),
    ),
    ...groups(claims).map(([budgetNodeId, ids]) =>
      tx.nutClaim.updateMany({ where: { id: { in: ids } }, data: { budgetNodeId } }),
    ),
  ]);
}

export async function getFinanceOverview(
  periodId: string,
  viewer: FinanceViewer,
  db: DbClient = prisma,
) {
  const [
    periods,
    period,
    rawNodes,
    rawParameters,
    incomeLines,
    monthlyFlows,
    rawLedger,
    accountingSummaries,
    claims,
    tax,
    refundAccounts,
    book,
  ] = await Promise.all([
    db.nutFinancePeriod.findMany({
      orderBy: { periodStart: "desc" },
      select: { id: true, label: true, operatingCohort: true, periodStart: true, periodEnd: true },
    }),
    db.nutFinancePeriod.findUnique({ where: { id: periodId } }),
    db.nutBudgetNode.findMany({
      where: { periodId, active: true },
      orderBy: { sortOrder: "asc" },
    }),
    db.nutBudgetParameter.findMany({ where: { periodId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.nutIncomeLine.findMany({
      where: { periodId },
      orderBy: { sortOrder: "asc" },
    }),
    db.nutMonthlyFlow.findMany({
      where: { periodId },
      orderBy: { month: "asc" },
    }),
    db.nutLedgerEntry.findMany({ where: { periodId } }),
    db.nutAccountingSummary.findMany({ where: { periodId }, orderBy: { id: "asc" } }),
    // 처리할 청구서는 어느 반기 예산이든 다 보여 준다(반기가 바뀌어도 지난 반기 청구서가 묻히지 않게).
    db.nutClaim.findMany({ where: { OR: [{ periodId }, { status: { in: ["review", "approved"] } }] }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    db.nutTaxSummary.findUnique({ where: { periodId } }),
    viewer.canEdit ? db.nutRefundAccount.findMany({ orderBy: { id: "asc" } }) : Promise.resolve([]),
    contractBook(db),
  ]);
  const placeholders = (
    await db.nutIncomePlaceholder.findMany({ where: { periodId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
  ).map((row) => ({ id: row.id, groupName: row.groupName, name: row.name, amount: toNumber(row.amount) }));
  if (!period)
    throw new Error(`NUT finance period ${periodId} was not found`);
  const groupRows = await db.nutIncomeGroup.findMany({ where: { periodId }, orderBy: { sortOrder: "asc" } });
  // 청구인·환급 계좌 주인(명단 ID → 이름·그핵드인 페이지·사진).
  const people = await directoryPeople(
    [...rawLedger.map((entry) => entry.claimantId), ...claims.map((claim) => claim.claimantId), ...refundAccounts.map((account) => account.personId)],
    db,
  );

  const parameters = rawParameters.map((parameter) => ({
    ...parameter,
    label: fillCohort(parameter.label, period.operatingCohort),
    description: fillCohort(parameter.description, period.operatingCohort),
  }));
  const allValues = parameterValues(parameters);
  const derivedParameters = DERIVED_PARAMETERS.filter((derived) => allValues.has(derived.id)).map((derived) => ({
    ...derived,
    label: fillCohort(derived.label, period.operatingCohort),
    value: allValues.get(derived.id)!,
  }));
  // 수입 계획의 실제 수입도 회계 내역에서 같은 이름으로 합산한다.
  const incomeByBucket = new Map<string, number>();
  rawLedger.forEach((entry) =>
    incomeByBucket.set(entry.bucket, (incomeByBucket.get(entry.bucket) ?? 0) + toNumber(entry.income)),
  );
  // 실제 지출은 회계 내역에서 항목별로 합산한다(저장된 spent는 쓰지 않는다). id로 이은 행은 id로, 아니면 이름으로.
  const spending = spendingByNode(rawNodes, rawLedger);
  const nodeNames = new Map(rawNodes.map((node) => [node.id, node.name]));
  // 다른 반기 예산의 청구서는 그 반기 항목 이름으로 보인다.
  const otherNodeIds = claims.flatMap((claim) => (claim.budgetNodeId && !nodeNames.has(claim.budgetNodeId) ? [claim.budgetNodeId] : []));
  const claimNodeNames = otherNodeIds.length
    ? new Map([
        ...nodeNames,
        ...(await db.nutBudgetNode.findMany({ where: { id: { in: otherNodeIds } }, select: { id: true, name: true } })).map(
          (node) => [node.id, node.name] as const,
        ),
      ])
    : nodeNames;
  // 이 반기에 들어오는 프로젝트 계약(입금 반기 기준)과 수입 계획(프로젝트 줄은 계약에서 계산 — 같은 이름의 예전 줄은 계획 금액만 바뀐다).
  const landing = book.rows.filter((row) => row.plan.some((item) => item.periodId === periodId));
  // 부가세·인건비·원천세는 대금과 다른 반기에 나갈 수 있어 따로 고른다.
  const parts = partsIn(book.rows, periodId);
  // 잔금 줄(carryAuto)은 지난 반기의 '지금 기준 예상 잔액'을 계획 금액으로 쓴다(지난 반기가 없으면 저장된 금액).
  const previousId = periods[periods.findIndex((item) => item.id === periodId) + 1]?.id;
  const carryLine = incomeLines.find((line) => line.carryAuto);
  const carryFrom = previousId && carryLine ? await previousBudget(previousId, viewer, db) : null;
  const carry = carryFrom?.closing ?? null;
  // 통장은 하나인데 예산은 겹친다: 지난 반기 예산에서 돈이 더 나가는 동안에도 이번 반기가 시작된다.
  // 그래서 잔금을 따로 기록하지 않고, 통장 잔액 = 지난 반기 돈 + 이번 반기 돈으로 보고 지난 반기 예산에서
  // 더 나갈 돈(더 들어올 돈을 뺀 순액, reserved)을 떼어 둔다. 잔금을 손으로 기록한 반기는 기록한 대로 둔다(두 번 세지 않게).
  const todayDate = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const overlap =
    carryFrom && !incomeByBucket.get(carryLine!.name) && (period.periodStart <= todayDate || rawLedger.length > 0)
      ? { ...carryFrom, reserved: carryFrom.cash - carryFrom.closing }
      : null;
  if (overlap) incomeByBucket.set(carryLine!.name, overlap.closing);
  const merged = mergeIncomeLines(
    periodId,
    incomeLines.map((line) => ({ ...line, budget: line.carryAuto && carry !== null ? carry : toNumber(line.budget) })),
    addPlaceholders(incomeGroups(periodId, book.rows), placeholders),
    new Set([
      ...book.rows.filter((row) => row.numbers.supply > 0).map((row) => row.group),
      ...placeholders.map((placeholder) => placeholder.groupName),
    ]),
  );
  const allIncomeLines = placeIncomeLines(
    [
      ...merged.lines,
      ...merged.added.map((line) => ({ ...line, note: null, taxClass: "taxable_gain" as const, closed: false, groupId: null })),
    ],
    groupRows,
  );
  // 예산 트리의 '부가세' 줄(가장 아래 지출 항목)은 손으로 적지 않고 이 반기에 들어오는 프로젝트 돈의 부가세로 계산한다.
  // 그래서 프로젝트를 다음 반기로 옮기면 이 반기 부가세 예산이 줄고 다음 반기 것이 는다. 저장된 금액은 쓰지 않는다(DB는 그대로).
  const parentIdSet = new Set(rawNodes.map((node) => node.parentId));
  const vatNode = rawNodes.find((node) => node.kind === "expense" && node.name.trim() === "부가세" && !parentIdSet.has(node.id));
  // 더미 프로젝트는 계약 없는 프로젝트 줄처럼 금액에서 부가세·인건비를 짐작한다.
  const estimateLines = [...allIncomeLines, ...placeholderLines(placeholders)];
  const vat = vatNode ? periodVat(parts.vat, estimateLines) : null;
  // '인건비' 대분류 아래 첫 항목(또는 '인건비'라는 가장 아래 항목)도 같은 방식: 이 반기에 들어오는 프로젝트의 팀원 용역비(periodPayout).
  const nameOf = new Map(rawNodes.map((node) => [node.id, node.name.trim()]));
  const payrollNode = rawNodes.find(
    (node) =>
      node.kind === "expense" &&
      !parentIdSet.has(node.id) &&
      (node.name.trim() === "인건비" || (node.parentId !== null && nameOf.get(node.parentId) === "인건비")),
  );
  const payroll = payrollNode ? periodPayout(parts.payroll, estimateLines, book.rules) : null;
  // '세금' 아래 '원천징수세'(또는 '원천세') 줄이 있으면 원천세는 그 줄로 빼고, 인건비 줄은 팀원 통장으로 가는 돈(용역비 − 원천세)만 센다.
  const withholdingNode = payroll
    ? rawNodes.find(
        (node) =>
          node.kind === "expense" &&
          !parentIdSet.has(node.id) &&
          ["원천징수세", "원천세"].includes(node.name.trim()) &&
          (node.parentId === null || nameOf.get(node.parentId) === "세금"),
      )
    : undefined;
  // 노드별 프로젝트 하위 줄(예산만, 쓴 돈은 아래에서 붙인다).
  const projectBudgets = new Map<string, Array<{ name: string; contractId?: string; group?: string; budget: number }>>();
  if (vatNode && vat) projectBudgets.set(vatNode.id, vat.lines.map((line) => ({ name: line.name, contractId: line.contractId, budget: line.vat })));
  if (payrollNode && payroll)
    projectBudgets.set(
      payrollNode.id,
      payroll.lines.map((line) => ({
        name: line.name,
        contractId: line.contractId,
        // 화면은 이 묶음('3Q 정규 프로젝트 인건비')으로 나눠 보여 준다.
        group: line.group,
        budget: withholdingNode ? line.payout - line.withholding : line.payout,
      })).filter((line) => line.budget > 0), // 원천세만 이 반기에 내는 프로젝트는 인건비 줄이 없다.
    );
  if (withholdingNode && payroll)
    projectBudgets.set(
      withholdingNode.id,
      payroll.lines.map((line) => ({ name: line.name, contractId: line.contractId, budget: line.withholding })).filter((line) => line.budget > 0),
    );
  const computed = (id: string) => {
    const lines = projectBudgets.get(id);
    return lines ? lines.reduce((sum, line) => sum + line.budget, 0) : null;
  };
  // 하위 줄의 쓴 돈: 그 항목으로 기록된 거래(spendingByNode와 같은 규칙: id로 이었으면 그 항목, 아니면 같은 이름).
  const projectLines = new Map(
    [...projectBudgets].map(([id, lines]) => {
      const name = nameOf.get(id);
      const entries = rawLedger
        .filter((entry) => (entry.budgetNodeId ? entry.budgetNodeId === id : entry.bucket === name))
        .map((entry) => ({ contractId: entry.contractId, detail: entry.detail, expense: toNumber(entry.expense) }));
      return [id, projectLineSpend(lines, entries)];
    }),
  );
  const nodeSnapshots: NodeSnapshot[] = rawNodes.map((node) => ({
    id: node.id,
    name: node.name,
    parentId: node.parentId,
    level: node.level,
    kind: node.kind,
    taxClass: node.taxClass,
    budget: computed(node.id) ?? toNumber(node.budget),
    spent: node.kind === "expense" ? (spending.get(node.id)?.spent ?? 0) : 0,
    sortOrder: node.sortOrder,
    formula: node.formula,
    // 부가세·인건비·원천징수세 줄은 계산식이 있어도 쓰지 않는다(위 금액이 이긴다).
    formulaKey: computed(node.id) !== null ? null : node.formulaKey,
    formulaExpression: computed(node.id) !== null ? null : node.formulaExpression,
    note: node.note,
    active: node.active,
    billing: toBilling(node.billing),
  }));
  const nodes = calculateNodes(nodeSnapshots, parameters, periodSeason(period.periodStart));
  const rawById = new Map(rawNodes.map((node) => [node.id, node]));
  const inheritedClosed = closedByAncestor(rawNodes);
  const parentIds = new Set(rawNodes.map((node) => node.parentId));
  const projectionLines: ProjectionLine[] = nodes
    .filter((node) => node.kind === "expense" && !parentIds.has(node.id))
    .map((node) => {
      const raw = rawById.get(node.id)!;
      return {
        id: node.id,
        budget: node.budget,
        actual: node.spent,
        closed: raw.closed || inheritedClosed.has(node.id),
        recurringAmount: raw.recurringAmount === null ? null : toNumber(raw.recurringAmount),
        recurringCount: raw.recurringCount,
        paidCount: spending.get(node.id)?.paidCount ?? 0,
      };
    });
  const projectionInput = new Map(projectionLines.map((line) => [line.id, line]));
  const budgetTree = nodes.map((node) => {
    const line = projectionInput.get(node.id);
    const raw = rawById.get(node.id)!;
    return {
      ...serializeNode(node),
      // 부가세·인건비·원천징수세 줄: 금액은 이 반기에 들어오는 프로젝트에서 계산하고, 프로젝트별 하위 줄을 같이 준다.
      ...(projectLines.has(node.id) && { projectLines: projectLines.get(node.id) }),
      // 인건비 줄의 묶음 순서(돈이 없는 묶음도 0원으로 보인다).
      ...(payroll && node.id === payrollNode?.id && { projectGroups: payrollGroupsFor(periodId) }),
      // 종료는 어느 단계의 지출 항목에나 둘 수 있다. closed는 자기 표시, closedByParent는 상위 항목이 종료돼서 종료로 보는지.
      ...(node.kind === "expense" && { closed: raw.closed, closedByParent: inheritedClosed.has(node.id) }),
      // 아래 값은 가장 아래 지출 항목에만 있다(상위 항목은 합계라 정기 지출을 따로 두지 않는다).
      ...(line && {
        recurringAmount: line.recurringAmount ?? undefined,
        recurringCount: line.recurringCount ?? undefined,
        paidCount: line.paidCount,
        projection: projectLine(line),
      }),
    };
  });
  const expenseLines = budgetTree
    .filter((node) => node.kind === "expense" && node.level === "minor")
    .map((node) => ({
      id: node.id,
      name: node.name,
      parentId: node.parentId ?? "",
      taxClass: node.taxClass,
      budget: node.budget,
      spent: node.spent,
      actual: node.actual,
      remaining: node.remaining,
      variance: node.variance,
      note: node.note,
    }));
  // 날짜 순, 같은 날은 기록한 순(엑셀에서 가져온 행은 시트 순서대로 기록 시각을 채웠다).
  let running = toNumber(period.openingCash);
  // 지난 반기 돈이 같은 통장에 있으면 그날까지의 지난 반기 잔액을 더해 통장 잔액으로 보인다.
  const previousBalance = (date: string) => overlap?.balances.filter((row) => row.date <= date).at(-1)?.balance ?? 0;
  const claimByLedger = new Map(claims.filter((c) => c.ledgerEntryId).map((c) => [c.ledgerEntryId!, c.id]));
  const claimOverseas = new Map(claims.filter((c) => c.ledgerEntryId).map((c) => [c.ledgerEntryId!, c.overseas]));
  const claimPay = new Map(claims.filter((c) => c.ledgerEntryId).map((c) => [c.ledgerEntryId!, c.payMethod]));
  const ledger = rawLedger
    .sort(
      (a, b) =>
        a.transactionDate.getTime() - b.transactionDate.getTime() ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    )
    .map((entry) => ({
      id: entry.id,
      date: dateOnly(entry.transactionDate),
      month: entry.month,
      type: entry.type,
      ...bucketView(entry, nodeNames),
      detail: entry.detail,
      income: toNumber(entry.income),
      expense: toNumber(entry.expense),
      balance: (running += toNumber(entry.income) - toNumber(entry.expense)) + previousBalance(dateOnly(entry.transactionDate)),
      // 결제 수단: 청구서에서 온 행은 청구서 값, 직접 적은 행은 거래 값. 둘 다 없으면 비운다.
      payMethod: payMethodOf(claimPay.get(entry.id) ?? entry.payMethod),
      claimId: claimByLedger.get(entry.id),
      teamId: entry.teamId ?? undefined,
      amount: toNumber(entry.amount),
      ...(({ name, personId, photo }) => ({ claimant: name, claimantPersonId: personId, claimantPhoto: photo }))(
        personFields(people, entry.claimantId, entry.claimantName),
      ),
      note: entry.note ?? undefined,
      source: entry.source,
      taxClass: entry.taxClass,
      contractId: entry.contractId ?? undefined,
      // 서비스 지출: 고른 값(청구서 → 거래), 없으면 내용으로 추정한 값. 다른 지출은 해외로 고른 것만 내려준다.
      ...(entry.type === "expense" && (claimOverseas.get(entry.id) ?? entry.overseas) && { overseas: true }),
      ...(isServiceExpense(entry.type, bucketView(entry, nodeNames).bucket) && {
        overseas: claimOverseas.get(entry.id) ?? entry.overseas ?? guessOverseas(entry.detail, bucketView(entry, nodeNames).bucket),
      }),
    }));
  // 들어온 돈에는 지난 반기에서 넘어온 잔금(지난 반기 예산에서 더 나갈 돈을 뺀 것)도 센다.
  const income = ledger.reduce((sum, entry) => sum + entry.income, 0) + (overlap?.closing ?? 0);
  const expense = ledger.reduce((sum, entry) => sum + entry.expense, 0);
  const currentCash = toNumber(period.openingCash) + income - expense + (overlap?.reserved ?? 0);
  // 아직 시작하지 않은 반기는 통장에 이 반기 돈이 없다. 지금 통장 잔액으로 바로 전 반기의 잔액을 보여준다
  // (기초 잔액으로 복사하지 않는다 — 잔금은 시작 후 '잔금' 수입으로 들어온다).
  const previous = periods.find((item) => item.periodEnd < period.periodStart);
  const carriedCash =
    period.periodStart > todayDate && !rawLedger.length && previous
      ? await (carryFrom ? Promise.resolve(carryFrom.cash) : periodClosingCash(db, previous.id)).then((amount) => ({
          periodId: previous.id,
          label: previous.label,
          amount,
        }))
      : undefined;
  // 프로젝트 금액(계약). 이 반기 분기의 계약 + 다른 반기 계약 중 이 반기에 들어오는 것(incomingContracts).
  const periodLabels = new Map(periods.map((item) => [item.id, item.label]));
  // 프로젝트 썸네일(DH 프로젝트 → 백서 썸네일). 대금은 다른 반기에 들어오고 부가세만 이 반기에 나가는 프로젝트도 있어
  // 수입 줄이 아니라 모든 계약에서 찾는다. 못 읽으면 기업명 카드로 그린다.
  const thumbnails = await incomeThumbnails(db, book.rows.flatMap((row) => (row.pastProjectId ? [row.pastProjectId] : [])));
  const timingView = ({ plan: _plan, quarter, ...rest }: PartTiming) => ({ ...rest, quarter: quarter ?? undefined });
  const contractView = (row: (typeof book.rows)[number]) => {
    const contract = book.raw.get(row.id)!;
    const input = toContractInput(contract);
    return {
      id: row.id,
      periodId: row.periodId,
      name: row.name,
      type: input.type,
      status: input.status,
      contractDate: input.contractDate ?? undefined,
      schedule: input.schedule,
      // 직접 정한 용역비 지급 달(없으면 입금 반기 말 달 — 계산값은 payoutMonth).
      payoutMonthInput: contract.payoutMonth ?? undefined,
      memberCount: contract.memberCount ?? undefined,
      note: contract.note ?? undefined,
      pastProjectId: contract.pastProjectId ?? undefined,
      thumbnailUrl: contract.pastProjectId ? (thumbnails.get(contract.pastProjectId) ?? null) : null,
      quarter: row.quarter,
      incomeGroup: row.group,
      // 입금 반기. receiptPeriodInput은 직접 정한 값('미리 입금됨'), receivedOnInput은 직접 적은 입금일.
      receiptPeriodId: row.receipt.periodId,
      receiptPeriodLabel: periodLabels.get(row.receipt.periodId) ?? row.receipt.periodId,
      receiptSource: row.receipt.source,
      // 분기를 알면 "2027-1q", 반기만 알면 없음. 부가세·인건비의 source: set(직접 정함)·paid(이은 지급 거래)·receipt(대금과 같이).
      receiptQuarter: row.receipt.quarter ?? undefined,
      vatTiming: timingView(row.vat),
      payrollTiming: timingView(row.payroll),
      withholdingTiming: timingView(row.withholding),
      receiptPeriodInput: contract.receiptPeriodId ?? undefined,
      receivedOnInput: contract.receivedOn ? dateOnly(contract.receivedOn) : undefined,
      // 이 반기에 들어오는(들어온) 돈.
      landingHere: row.plan.filter((item) => item.periodId === periodId).reduce((sum, item) => sum + item.amount, 0),
      ...row.numbers,
    };
  };
  const contracts = book.rows.filter((row) => row.periodId === periodId).map(contractView);
  // 다른 반기 계약 중 이 반기에 대금이 들어오거나 부가세·인건비가 나가는 것.
  const dueHere = (row: (typeof book.rows)[number]) =>
    landing.includes(row) ||
    (row.numbers.installments.length > 0 && [...parts.vat, ...parts.payroll].some((item) => item.id === row.id));
  const incomingContracts = book.rows.filter((row) => row.periodId !== periodId && dueHere(row)).map(contractView);
  // 예상 잔액: 수입은 수입 계획 줄(프로젝트 줄 포함)로만 센다. 계약은 이 반기에 들어오는 것의 부가세·용역비만 뺀다.
  // 예산에 '부가세' 줄이 있으면 부가세는 그 줄(남은 예산)로 빠지므로 계약에서는 용역비만 뺀다(두 번 빼지 않는다).
  const { lines: _lines, ...projection } = projectPeriod({
    currentCash,
    reserved: overlap?.reserved,
    lines: projectionLines,
    contracts: projectContracts(book.rows.map((row) => numbersIn(row, periodId)), { vatInBudget: Boolean(vat), payoutInBudget: Boolean(payroll) }),
    plan: {
      openingCash: toNumber(period.openingCash),
      income: allIncomeLines.reduce((sum, line) => sum + line.budget, 0),
      expense: budgetTree.filter((node) => node.parentId === null && node.kind === "expense").reduce((sum, node) => sum + node.budget, 0),
      ledgerIncome: income,
      ledgerExpense: expense,
    },
    incomes: allIncomeLines.map((line) => ({
      budget: line.budget,
      actual: incomeByBucket.get(line.name) ?? 0,
      closed: line.closed || line.closedByParent,
    })),
  });
  const incomeBudget = allIncomeLines.reduce((sum, line) => sum + line.budget, 0);
  // 지출 예산도 저장값 대신 예산 트리(대분류 합계)에서 계산한다. 저장값은 가져오기 등으로 어긋날 수 있다.
  const expenseBudget = budgetTree
    .filter((node) => node.parentId === null && node.kind === "expense")
    .reduce((sum, node) => sum + node.budget, 0);
  const plan = {
    income: incomeBudget,
    expense: expenseBudget,
    net: incomeBudget - expenseBudget,
  };
  const actual = { income, expense, net: income - expense };
  const variance = {
    income: income - incomeBudget,
    expense: expense - expenseBudget,
    net: actual.net - plan.net,
  };
  const remaining = {
    income: incomeBudget - income,
    expense: expenseBudget - expense,
    net: plan.net - actual.net,
  };
  return {
    periods: periods.map((item) => ({
      id: item.id,
      label: item.label,
      operatingCohort: item.operatingCohort,
      start: dateOnly(item.periodStart),
      end: dateOnly(item.periodEnd),
    })),
    viewer: { canEdit: viewer.canEdit },
    period: {
      id: period.id,
      label: period.label,
      operatingCohort: period.operatingCohort,
      start: dateOnly(period.periodStart),
      end: dateOnly(period.periodEnd),
      asOf: dateOnly(period.asOf),
    },
    fiscalYear: {
      label: period.fiscalYearLabel,
      start: dateOnly(period.fiscalYearStart),
      end: dateOnly(period.fiscalYearEnd),
    },
    openingCash: toNumber(period.openingCash),
    currentCash,
    carriedCash,
    // 지난 반기 예산과 겹치는 동안: 지난 반기 예산에서 더 나갈 돈과 더 들어올 돈(지난 반기 화면과 같은 숫자).
    overlap: overlap
      ? { periodId: overlap.id, label: overlap.label, operatingCohort: overlap.operatingCohort, toPay: overlap.reserved + overlap.toCome, toCome: overlap.toCome }
      : undefined,
    incomeBudget,
    incomeActual: income,
    expenseBudget,
    expenseActual: expense,
    plan,
    actual,
    variance,
    remaining,
    projection,
    contracts,
    incomingContracts,
    contractRules: book.rules,
    budgetTree,
    parameters,
    derivedParameters,
    budgetLines: expenseLines,
    incomePlaceholders: placeholders,
    incomeGroups: groupRows.map(({ id, name, sortOrder, closed, kind }) => ({ id, name, sortOrder, closed, kind: kind ?? undefined })),
    incomeLines: allIncomeLines.map((line) => {
      const budget = line.budget;
      const lineActual = incomeByBucket.get(line.name) ?? 0;
      return {
        id: line.id,
        name: line.name,
        budget,
        actual: lineActual,
        remaining: budget - lineActual,
        variance: lineActual - budget,
        sortOrder: line.sortOrder,
        note: line.note ?? undefined,
        taxClass: line.taxClass,
        groupId: line.groupId,
        closed: line.closed,
        closedByParent: line.closedByParent,
        // 프로젝트 줄: 계획 금액은 이 반기에 들어올 계약 합계다(손으로 고치지 않는다).
        byContract: Boolean(line.contracts),
        contracts: line.contracts?.map((item) => ({
          ...item,
          thumbnailUrl: item.pastProjectId ? (thumbnails.get(item.pastProjectId) ?? null) : null,
        })),
        carryAuto: "carryAuto" in line && line.carryAuto && carry !== null,
        projectGroup: groupQuarter(line.name) !== null,
      };
    }),
    monthlyFlows: monthlyFlows.map((flow) => {
      const budget = toNumber(flow.budget);
      const flowActual = toNumber(flow.actual);
      return {
        month: flow.month,
        label: flow.label,
        budget,
        actual: flowActual,
        remaining: budget - flowActual,
        variance: flowActual - budget,
        income: toNumber(flow.income),
      };
    }),
    ledger,
    // 내용(내역명)으로 항목을 추천하는 데 쓰는 지난 반기 기록. 거래를 적는 사람(편집 권한)에게만.
    categoryHints: viewer.canEdit
      ? await readCategoryHints(db, periodId)
      : [],
    ...accountingView(opsTeamBudgets(autoTeamBudgets(accountingSummaries, [...book.raw.values()], allValues), expenseLines), rawLedger, nodeNames, people),
    refundAccounts: refundAccounts.map((account) => {
      const person = account.personId ? people.get(account.personId) : undefined;
      return {
        id: account.id,
        name: person?.name ?? account.name ?? "",
        cohort: person ? `${person.cohort}기` : (account.cohort ?? undefined),
        personId: person?.personId,
        photo: person?.photo ?? undefined,
        email: account.email ?? undefined,
        bankAccount: account.bankAccount,
      };
    }).sort((a, b) => (parseInt(a.cohort ?? "", 10) || 999) - (parseInt(b.cohort ?? "", 10) || 999) || a.name.localeCompare(b.name, "ko")),
    claims: claims.map((claim) => {
      const canSeeAccount = viewer.canEdit || claim.memberId === viewer.memberId;
      // 청구서에 계좌가 없으면 환급 계좌 명단에서 같은 이름을 찾아 보여준다(처리 권한자에게만).
      const fallback = viewer.canEdit && !claim.bankAccount && claim.claimantId
        ? refundAccounts.find((account) => account.personId === claim.claimantId)?.bankAccount
        : undefined;
      const claimant = personFields(people, claim.claimantId, claim.claimantName);
      return {
        id: claim.id,
        // 어느 반기 예산에서 나갈 돈인지. 보고 있는 반기와 다를 수 있다.
        periodId: claim.periodId,
        date: dateOnly(claim.date),
        detail: claim.detail,
        amount: toNumber(claim.amount),
        claimant: claimant.name ?? "이름 미상",
        claimantPersonId: claimant.personId,
        claimantPhoto: claimant.photo,
        ...bucketView(claim, claimNodeNames),
        status: claim.status,
        source: claim.source,
        prepaid: claim.prepaid,
        payMethod: toPayMethod(claim.payMethod),
        taxInvoice: claim.taxInvoice,
        // 청구서에서 고르기 전에는 내용으로 추정한 값을 보여준다(세금 계산도 같은 추정을 쓴다).
        overseas: claim.overseas ?? guessOverseas(claim.detail, bucketView(claim, claimNodeNames).bucket),
        slackLink: claim.slackLink ?? undefined,
        mine: claim.memberId === viewer.memberId,
        bankAccount: canSeeAccount ? (claim.bankAccount ?? fallback ?? undefined) : undefined,
        note: claim.note ?? undefined,
        rejectReason: claim.rejectReason ?? undefined,
        reviewedAt: claim.reviewedAt?.toISOString(),
        paidAt: claim.paidAt?.toISOString(),
        ledgerEntryId: claim.ledgerEntryId ?? undefined,
      };
    }),
    tax: tax
      ? {
          taxableGains: toNumber(tax.taxableGains),
          nonTaxableGains: toNumber(tax.nonTaxableGains),
          deductibleExpenses: toNumber(tax.deductibleExpenses),
          nonDeductibleExpenses: toNumber(tax.nonDeductibleExpenses),
          freelanceContractCost: toNumber(tax.freelanceContractCost),
          corporateTax: toNumber(tax.corporateTax),
          withholdingTax: toNumber(tax.withholdingTax),
          vat: toNumber(tax.vat),
          totalTax: toNumber(tax.totalTax),
        }
      : {
          taxableGains: income,
          nonTaxableGains: 0,
          deductibleExpenses: 0,
          nonDeductibleExpenses: 0,
          freelanceContractCost: 0,
          corporateTax: 0,
          withholdingTax: 0,
          vat: 0,
          totalTax: 0,
        },
  };
}

// ---------- 예상 잔액 ----------
// 반기 말에 남을 돈 = 지금 잔액 + 들어올 돈 − 나갈 돈.
// 지출 항목마다 반기 말까지 쓸 돈(expected)을 이렇게 본다:
//   종료        → 지금까지 쓴 돈. 남은 예산은 풀리고, 넘긴 돈은 그대로 확정.
//   정기 지출   → 쓴 돈 + 회당 금액 × 남은 횟수(총 횟수 − 지출 건수).
//   아무것도 없음 → max(예산, 쓴 돈). 남은 예산은 다 쓴다고 본다(보수적으로).
// 수입은 종료면 받은 돈 그대로, 아니면 max(계획, 받은 돈).
export type ProjectionBasis = "closed" | "recurring" | "budget";

export type ProjectionLine = {
  id: string;
  budget: number;
  actual: number;
  closed: boolean;
  recurringAmount: number | null;
  recurringCount: number | null;
  // 이 항목으로 기록된 지출 건수. 정기 지출의 남은 횟수를 셀 때만 쓴다.
  paidCount: number;
};

export function projectLine(line: ProjectionLine) {
  const recurring = !line.closed && line.recurringAmount && line.recurringCount;
  const remainingCount = recurring ? Math.max(0, line.recurringCount! - line.paidCount) : 0;
  const basis: ProjectionBasis = line.closed ? "closed" : recurring ? "recurring" : "budget";
  const expected =
    basis === "closed"
      ? line.actual
      : basis === "recurring"
        ? line.actual + line.recurringAmount! * remainingCount
        : Math.max(line.budget, line.actual);
  // overrun > 0이면 반기 말에 예산을 그만큼 넘긴다(초과 예상), < 0이면 남긴다.
  return { basis, expected, toSpend: expected - line.actual, overrun: expected - line.budget, remainingCount };
}

/**
 * 예산안 기준 잔액(기초 + 수입 계획 − 지출 예산) → 지금 기준 예상 잔액까지, 무엇 때문에 얼마 달라졌는지.
 * 각 줄은 잔액에 미치는 영향(+ 늘림, − 줄임)이고, 합치면 정확히 두 잔액의 차이가 된다(못 나눈 나머지는 '그 밖' 한 줄).
 */
export function periodBridge(
  plan: { openingCash: number; income: number; expense: number; ledgerIncome: number; ledgerExpense: number },
  lines: Array<ReturnType<typeof projectLine>>,
  incomes: Array<{ budget: number; actual: number; closed: boolean }>,
  incomeToCome: number,
  contractsToPay: number,
  closing: number,
) {
  const planned = plan.openingCash + plan.income - plan.expense;
  const pos = (v: number) => Math.max(0, v);
  const closed = lines.filter((l) => l.basis === "closed");
  const open = lines.filter((l) => l.basis !== "closed");
  const budgetedSpent = lines.reduce((t, l) => t + (l.expected - l.toSpend), 0); // 예산 줄에 잡힌 쓴 돈
  const items = [
    { key: "income", label: "수입이 계획과 다름", amount: plan.ledgerIncome + incomeToCome - plan.income },
    { key: "closedSaved", label: "잠근 항목에서 아낀 돈", amount: closed.reduce((t, l) => t + pos(-l.overrun), 0) },
    { key: "closedOver", label: "잠근 항목에서 넘친 돈", amount: -closed.reduce((t, l) => t + pos(l.overrun), 0) },
    { key: "openOver", label: "진행 중 항목의 예산 초과 예상", amount: -open.reduce((t, l) => t + pos(l.overrun), 0) },
    { key: "openSaved", label: "정기 지출이 예산보다 덜 나갈 예정", amount: open.reduce((t, l) => t + pos(-l.overrun), 0) },
    { key: "unbudgeted", label: "예산 항목에 안 묶인 지출", amount: -(plan.ledgerExpense - budgetedSpent) },
    { key: "contracts", label: "프로젝트 부가세·용역비(예산 밖)", amount: -contractsToPay },
  ];
  void incomes;
  const rest = closing - planned - items.reduce((t, i) => t + i.amount, 0);
  if (Math.abs(rest) >= 1) items.push({ key: "rest", label: "그 밖(예산 합계·기초 잔액 차이 등)", amount: rest });
  return items.filter((i) => Math.round(i.amount) !== 0);
}

export function projectPeriod(input: {
  currentCash: number;
  // 통장 잔액(currentCash) 중 지난 반기 예산에서 더 나갈 돈(더 들어올 돈을 뺀 순액). 이 반기 돈이 아니라서 뺀다.
  reserved?: number;
  lines: ProjectionLine[];
  incomes: Array<{ budget: number; actual: number; closed: boolean }>;
  // 이 반기에 들어오는 프로젝트 계약(projectContracts). 들어올 돈은 수입 계획의 프로젝트 줄(incomes)에 이미 있어서
  // 여기서는 나갈 돈(부가세·용역비)만 뺀다 — 같은 돈을 두 번 세지 않는다.
  contracts?: ReturnType<typeof projectContracts>;
  // 예산안 기준 잔액과의 차이(bridge)를 맞추는 데 쓴다. 없으면 bridge를 비운다.
  plan?: { openingCash: number; income: number; expense: number; ledgerIncome: number; ledgerExpense: number };
}) {
  const contracts = input.contracts ?? projectContracts([]);
  const lines = input.lines.map((line) => ({ id: line.id, ...projectLine(line) }));
  const sum = (basis: ProjectionBasis) =>
    lines.filter((line) => line.basis === basis).reduce((total, line) => total + line.toSpend, 0);
  const incomeToCome = input.incomes
    .filter((line) => !line.closed)
    .reduce((total, line) => total + Math.max(0, line.budget - line.actual), 0);
  const budgetRest = sum("budget");
  const scheduled = sum("recurring");
  // 종료한 항목이 예산보다 덜 쓴 돈(+) 또는 더 쓴 돈(−). 이미 지금 잔액에 들어 있어 설명용이다.
  const closedSaved = -lines.filter((line) => line.basis === "closed").reduce((total, line) => total + line.overrun, 0);
  const closing = input.currentCash + incomeToCome - budgetRest - scheduled - contracts.toPay - (input.reserved ?? 0);
  return {
    currentCash: input.currentCash,
    incomeToCome,
    budgetRest,
    scheduled,
    closedSaved,
    overrun: lines.reduce((total, line) => total + Math.max(0, line.overrun), 0),
    contracts,
    closing,
    bridge: input.plan ? periodBridge(input.plan, lines, input.incomes, incomeToCome, contracts.toPay, closing) : [],
    lines,
  };
}

async function periodClosingCash(db: DbClient, periodId: string) {
  const [period, net] = await Promise.all([
    db.nutFinancePeriod.findUniqueOrThrow({ where: { id: periodId }, select: { openingCash: true } }),
    db.nutLedgerEntry.aggregate({ where: { periodId }, _sum: { income: true, expense: true } }),
  ]);
  return toNumber(period.openingCash) + toNumber(net._sum.income) - toNumber(net._sum.expense);
}

type TaxClass =
  | "non_taxable_gain"
  | "taxable_gain"
  | "tax_deductible_expense"
  | "non_tax_deductible_expense"
  | "tax";

// 예산 산출식(파라미터)으로 정해지는 예산액을 다시 계산해 저장하고, 반기 지출 예산 합계를 갱신한다.
// 실제 지출(spent)은 저장하지 않고 조회 때 회계 내역에서 계산한다(getFinanceOverview).
// 하위 항목이 없는 항목은 자기 금액(amount)을 저장한다 — 결제 시기가 아니라 0으로 잡혀도 금액은 남겨야 다음 해에 쓴다.
async function syncBudgetRollups(tx: Prisma.TransactionClient, periodId: string) {
  const [period, rawNodes, parameters] = await Promise.all([
    tx.nutFinancePeriod.findUniqueOrThrow({ where: { id: periodId }, select: { periodStart: true } }),
    tx.nutBudgetNode.findMany({ where: { periodId, active: true }, orderBy: { sortOrder: "asc" } }),
    tx.nutBudgetParameter.findMany({ where: { periodId } }),
  ]);
  const calculated = calculateNodes(rawNodes.map(toSnapshot), parameters, periodSeason(period.periodStart));
  const parents = new Set(calculated.map((node) => node.parentId));
  await Promise.all(
    calculated.map((node) =>
      tx.nutBudgetNode.update({
        where: { id: node.id },
        data: { budget: BigInt(parents.has(node.id) ? node.budget : node.amount) },
      }),
    ),
  );
  const expenseBudget = calculated
    .filter((node) => node.parentId === null && node.kind === "expense")
    .reduce((sum, node) => sum + node.budget, 0);
  await tx.nutFinancePeriod.update({ where: { id: periodId }, data: { expenseBudget: BigInt(expenseBudget) } });
}

function toSnapshot(node: Awaited<ReturnType<typeof prisma.nutBudgetNode.findMany>>[number]): NodeSnapshot {
  return {
    id: node.id,
    name: node.name,
    parentId: node.parentId,
    level: node.level,
    kind: node.kind,
    taxClass: node.taxClass,
    budget: toNumber(node.budget),
    spent: toNumber(node.spent),
    sortOrder: node.sortOrder,
    formula: node.formula,
    formulaKey: node.formulaKey,
    formulaExpression: node.formulaExpression,
    note: node.note,
    active: node.active,
    billing: toBilling(node.billing),
  };
}

export class ParameterInUseError extends Error {}

// ---------- 예산 변수 ----------

export async function updateBudgetParameter(
  periodId: string,
  id: string,
  input: { value?: number; label?: string; unit?: string; description?: string },
) {
  return prisma.$transaction(async (tx) => {
    await tx.nutBudgetParameter.update({ where: { periodId_id: { periodId, id } }, data: input });
    await syncBudgetRollups(tx, periodId);
    return periodId;
  });
}

export async function createBudgetParameter(
  periodId: string,
  input: { id: string; label: string; value: number; unit: string; description: string; category?: string },
) {
  return prisma.$transaction(async (tx) => {
    const last = await tx.nutBudgetParameter.findFirst({ where: { periodId }, orderBy: { sortOrder: "desc" } });
    await tx.nutBudgetParameter.create({ data: { periodId, ...input, sortOrder: (last?.sortOrder ?? 0) + 1 } });
    await syncBudgetRollups(tx, periodId);
    return periodId;
  });
}

export async function deleteBudgetParameter(periodId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const parameter = await tx.nutBudgetParameter.findUnique({ where: { periodId_id: { periodId, id } } });
    if (!parameter) throw new Error(`환경설정 변수 '${id}'를 찾을 수 없습니다.`);
    const nodes = await tx.nutBudgetNode.findMany({ where: { periodId, active: true } });
    const used = nodes.some((node) =>
      formulaUsesParameter(node.formulaExpression ?? formulaExpressionFor(null, node.formulaKey), id),
    );
    if (used)
      throw new ParameterInUseError(`'${parameter.label}' 변수는 산출식에서 사용 중이라 삭제할 수 없습니다.`);
    await tx.nutBudgetParameter.delete({ where: { periodId_id: { periodId, id } } });
    await syncBudgetRollups(tx, periodId);
    return periodId;
  });
}

// ---------- 예산 항목 ----------

export async function createBudgetNode(
  periodId: string,
  input: {
    name: string;
    parentId: string | null;
    level: "major" | "middle" | "minor";
    kind: "income" | "expense" | "tax";
    taxClass: TaxClass;
    budget: number;
    formula?: string | null;
    formulaKey?: string | null;
    formulaExpression?: string | null;
    note?: string | null;
    billing?: Billing;
  },
) {
  return prisma.$transaction(async (tx) => {
    if (input.formulaExpression)
      checkFormula(input.formulaExpression, parameterValues(await tx.nutBudgetParameter.findMany({ where: { periodId } })));
    const last = await tx.nutBudgetNode.findFirst({
      where: { periodId, active: true, parentId: input.parentId, level: input.level },
      orderBy: { sortOrder: "desc" },
    });
    await tx.nutBudgetNode.create({
      data: {
        id: `budget-node-${crypto.randomUUID()}`,
        periodId,
        name: input.name,
        parentId: input.parentId,
        level: input.level,
        kind: input.kind,
        taxClass: input.taxClass,
        budget: BigInt(input.budget),
        spent: 0n,
        sortOrder: (last?.sortOrder ?? 0) + 1,
        formula: input.formula ?? null,
        formulaKey: input.formulaKey ?? null,
        formulaExpression: input.formulaExpression ?? null,
        note: input.note ?? null,
        active: true,
        billing: input.billing ?? "every",
      },
    });
    await syncBudgetRollups(tx, periodId);
    return periodId;
  });
}

export async function updateBudgetNode(
  id: string,
  input: Partial<{
    name: string;
    parentId: string | null;
    level: "major" | "middle" | "minor";
    kind: "income" | "expense" | "tax";
    taxClass: TaxClass;
    budget: number;
    formula: string | null;
    formulaKey: string | null;
    formulaExpression: string | null;
    note: string | null;
    sortOrder: number;
    active: boolean;
    billing: Billing;
    closed: boolean;
    recurringAmount: number | null;
    recurringCount: number | null;
  }>,
) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.nutBudgetNode.findUniqueOrThrow({ where: { id } });
    if (input.formulaExpression)
      checkFormula(
        input.formulaExpression,
        parameterValues(await tx.nutBudgetParameter.findMany({ where: { periodId: before.periodId } })),
      );
    const renamed = input.name !== undefined && input.name !== before.name;
    const deleting = input.active === false && before.active;
    // 이름을 바꾸거나 지우기 전에, 예전 이름으로만 이어지던 행을 id로 잇는다.
    // 이름은 거래·청구서에 기록 당시 이름으로 남기고 고치지 않는다 — 화면은 id로 지금 이름을 보여준다.
    if (renamed || deleting) await linkByName(tx, before.periodId);
    if (deleting) {
      const [entries, claims] = await Promise.all([
        tx.nutLedgerEntry.count({ where: { budgetNodeId: id } }),
        tx.nutClaim.count({ where: { budgetNodeId: id } }),
      ]);
      if (entries || claims)
        throw new ClaimStateError(
          `'${before.name}' 항목에 연결된 ${[entries && `거래 ${entries}건`, claims && `청구서 ${claims}건`].filter(Boolean).join("·")}이 있어 지울 수 없습니다. ` +
            "거래 내역·청구서에서 다른 예산 항목으로 바꾼 뒤 지우세요.",
        );
    }
    await tx.nutBudgetNode.update({
      where: { id },
      data: {
        ...input,
        ...(input.budget === undefined ? {} : { budget: BigInt(input.budget) }),
        ...(input.recurringAmount === undefined
          ? {}
          : { recurringAmount: input.recurringAmount === null ? null : BigInt(input.recurringAmount) }),
      },
    });
    await syncBudgetRollups(tx, before.periodId);
    return before.periodId;
  });
}

export async function reorderBudgetNodes(ids: string[]) {
  return prisma.$transaction(async (tx) => {
    const nodes = await tx.nutBudgetNode.findMany({ where: { id: { in: ids }, active: true } });
    if (nodes.length !== ids.length) throw new Error("정렬할 항목을 찾을 수 없습니다.");
    const first = nodes[0]!;
    if (nodes.some((node) => node.parentId !== first.parentId || node.level !== first.level || node.periodId !== first.periodId))
      throw new Error("같은 계층의 항목만 정렬할 수 있습니다.");
    await Promise.all(ids.map((id, index) => tx.nutBudgetNode.update({ where: { id }, data: { sortOrder: index + 1 } })));
    return first.periodId;
  });
}

// ---------- 회계 내역 ----------

type LedgerInput = {
  date: string;
  type: "income" | "expense";
  bucket: string;
  // 지출의 예산 항목 id. 주면 bucket은 그 항목의 지금 이름이 된다. 없으면 bucket 이름으로 찾는다.
  budgetNodeId?: string | null;
  detail: string;
  amount: number;
  // 청구인. 화면은 그핵드인 페이지 ID(claimantPersonId)를 보내고, 이름(claimant)만 오면 명단에서 찾는다
  // (명단에 없으면 이름만 남긴다). claimantId는 명단 ID를 그대로 쓸 때(청구서 지급).
  claimant?: string | null;
  claimantPersonId?: string | null;
  claimantId?: string | null;
  note?: string | null;
  source?: string;
  taxClass: TaxClass;
  teamId?: string | null;
  // 이 거래가 어느 프로젝트 금액(계약)의 돈인지: 수입이면 받은 돈, 지출이면 팀원 용역비(인건비) 지급. null이면 연결 해제.
  contractId?: string | null;
  // 직접 적는 지출의 결제 수단. 청구서에서 온 행은 청구서 값을 쓴다.
  payMethod?: PayMethod | null;
};

function ledgerData(input: LedgerInput) {
  const amount = Math.max(0, Math.round(input.amount));
  return {
    transactionDate: new Date(`${input.date}T00:00:00Z`),
    month: Number(input.date.slice(5, 7)),
    type: input.type,
    bucket: input.bucket,
    detail: input.detail,
    income: input.type === "income" ? BigInt(amount) : 0n,
    expense: input.type === "expense" ? BigInt(amount) : 0n,
    amount: BigInt(amount),
    note: input.note ?? null,
    taxClass: input.taxClass,
    teamId: input.teamId ?? null,
    contractId: input.contractId ?? null,
  };
}

async function assertContract(db: DbClient, contractId: string | null | undefined) {
  if (contractId && !(await db.nutProjectContract.findUnique({ where: { id: contractId }, select: { id: true } })))
    throw new ClaimStateError("그 프로젝트 금액을 찾지 못했습니다.");
}

async function assertTeamInPeriod(db: DbClient, teamId: string | null | undefined, periodId: string) {
  if (!teamId) return;
  const team = await db.nutAccountingSummary.findUnique({ where: { id: teamId } });
  if (!team || team.periodId !== periodId) throw new ClaimStateError("같은 반기의 팀만 고를 수 있습니다.");
}

// 지난 반기와 자동으로 이어진 잔금 줄에는 수입을 따로 적지 않는다(같은 돈을 두 번 세게 된다).
async function assertNotCarried(db: DbClient, periodId: string, input: { type: string; bucket: string }) {
  if (input.type !== "income") return;
  if (await db.nutIncomeLine.findFirst({ where: { periodId, name: input.bucket, carryAuto: true }, select: { id: true } }))
    throw new ClaimStateError("이 잔금은 지난 반기 예산에서 자동으로 이어져요. 따로 기록하지 않아도 돼요.");
}

async function claimantData(db: DbClient, input: Pick<LedgerInput, "claimant" | "claimantPersonId" | "claimantId" | "date">) {
  if (input.claimantId !== undefined)
    return { claimantId: input.claimantId, claimantName: input.claimantId ? null : input.claimant?.trim() || null };
  const person = await resolvePerson({ personId: input.claimantPersonId, name: input.claimant }, input.date, db);
  return { claimantId: person.id, claimantName: person.name };
}

// 잔액·실제 지출·수입 합계는 모두 조회 때 회계 내역에서 계산하므로 행만 쓰면 된다.
async function insertLedgerEntry(tx: Prisma.TransactionClient, periodId: string, input: LedgerInput) {
  await assertTeamInPeriod(tx, input.teamId, periodId);
  await assertContract(tx, input.contractId);
  await assertNotCarried(tx, periodId, input);
  const { bucket, budgetNodeId } = await resolveBudgetNode(tx, periodId, input);
  return tx.nutLedgerEntry.create({
    data: {
      id: `ledger-${crypto.randomUUID()}`,
      periodId,
      ...ledgerData(input),
      ...(await claimantData(tx, input)),
      bucket,
      budgetNodeId,
      balance: 0n,
      source: input.source ?? "Manual",
      payMethod: input.type === "expense" ? (input.payMethod ?? null) : null,
    },
  });
}

export async function createLedgerEntry(periodId: string, input: LedgerInput) {
  await prisma.$transaction((tx) => insertLedgerEntry(tx, periodId, input));
  return periodId;
}

// periodId를 주면 거래를 다른 반기 예산으로 옮긴다(날짜는 그대로). 돌려주는 값은 옮기기 전 반기 — 보고 있던 화면이다.
export async function updateLedgerEntry(id: string, { periodId: target, ...input }: Partial<LedgerInput> & { periodId?: string }) {
  const before = await prisma.nutLedgerEntry.findUniqueOrThrow({ where: { id } });
  const periodId = target ? await resolvePeriodId(target) : before.periodId;
  const viewing = before.periodId;
  const moved = periodId !== viewing;
  const merged: LedgerInput = {
    date: dateOnly(before.transactionDate),
    type: before.type,
    bucket: before.bucket,
    detail: before.detail,
    amount: toNumber(before.amount),
    note: before.note,
    taxClass: before.taxClass,
    teamId: moved ? null : before.teamId,
    contractId: before.contractId,
    ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
  };
  await assertTeamInPeriod(prisma, merged.teamId, periodId);
  await assertContract(prisma, merged.contractId);
  await assertNotCarried(prisma, periodId, merged);
  // 항목(이름·id)이나 수입/지출을 바꿀 때만 다시 잇는다. 같은 항목 그대로면 기록 당시 이름을 남긴다.
  let link = { bucket: before.bucket, budgetNodeId: before.budgetNodeId };
  if (moved || input.bucket !== undefined || input.budgetNodeId !== undefined || merged.type !== before.type) {
    const resolved = await resolveBudgetNode(prisma, periodId, {
      type: merged.type,
      bucket: merged.bucket,
      budgetNodeId: input.budgetNodeId,
    });
    link = resolved.budgetNodeId && resolved.budgetNodeId === before.budgetNodeId ? link : resolved;
  }
  const claimant =
    // 청구인을 안 보냈으면 그대로 둔다.
    input.claimant !== undefined || input.claimantPersonId !== undefined || input.claimantId !== undefined
      ? await claimantData(prisma, merged)
      : { claimantId: before.claimantId, claimantName: before.claimantName };
  await prisma.$transaction(async (tx) => {
    await tx.nutLedgerEntry.update({
      where: { id },
      data: { periodId, ...ledgerData(merged), ...claimant, bucket: link.bucket, budgetNodeId: link.budgetNodeId },
    });
    // 청구서에서 온 거래면 청구서도 같은 예산으로 옮긴다.
    if (moved)
      await tx.nutClaim.updateMany({
        where: { ledgerEntryId: id },
        data: { periodId, bucket: link.bucket, budgetNodeId: link.budgetNodeId },
      });
  });
  return viewing;
}

const payMethodOf = (value: string | null | undefined) => (value ? toPayMethod(value) : undefined);

// 개인카드에는 세금계산서 체크 칸이 없다. 개인카드로 바꾸면 해 둔 체크를 풀어 안 보이는 채로 공제되지 않게 한다.
const payMethodData = (payMethod: PayMethod) =>
  payMethod === "personal_card" ? { payMethod, prepaid: true, taxInvoice: false } : { payMethod, prepaid: false };

// 거래의 결제 수단. 청구서에서 온 행이면 청구서에(청구서 화면의 칩과 같다), 아니면 거래에 적는다.
export async function setLedgerPayMethod(id: string, value: PayMethod) {
  const claim = await prisma.nutClaim.findFirst({ where: { ledgerEntryId: id }, select: { id: true } });
  if (claim)
    await prisma.nutClaim.update({ where: { id: claim.id }, data: payMethodData(value) });
  else await prisma.nutLedgerEntry.update({ where: { id }, data: { payMethod: value } });
}

// 거래의 국내·해외. 청구서에서 온 행이면 청구서에, 아니면 거래에 적는다(세금 계산은 청구서 값을 먼저 본다).
export async function setLedgerOverseas(id: string, value: boolean) {
  const claim = await prisma.nutClaim.findFirst({ where: { ledgerEntryId: id }, select: { id: true } });
  if (claim) await prisma.nutClaim.update({ where: { id: claim.id }, data: { overseas: value } });
  else await prisma.nutLedgerEntry.update({ where: { id }, data: { overseas: value } });
}

// 거래의 세금계산서·지출증빙 여부. 청구서에만 적는 값이라 직접 적은 거래에는 없다.
export async function setLedgerTaxInvoice(id: string, value: boolean) {
  const { count } = await prisma.nutClaim.updateMany({ where: { ledgerEntryId: id }, data: { taxInvoice: value } });
  if (!count) throw new ClaimStateError("청구서에서 온 거래만 세금계산서 여부를 적을 수 있습니다.");
}

// 청구서 지급으로 생긴 내역을 지우면 청구서는 '승인'으로 되돌린다(지급 취소).
export async function deleteLedgerEntry(id: string) {
  return prisma.$transaction(async (tx) => {
    const entry = await tx.nutLedgerEntry.findUniqueOrThrow({ where: { id } });
    await tx.nutClaim.updateMany({
      where: { ledgerEntryId: id },
      data: { ledgerEntryId: null, status: "approved", paidAt: null },
    });
    await tx.nutLedgerEntry.delete({ where: { id } });
    return entry.periodId;
  });
}

// ---------- 청구서 ----------

export class ClaimStateError extends Error {}


// 청구서는 Slack 워크플로 단계(app/api/slack/events)에서만 만든다. id를 주면 그 id로 한 번만
// 만든다(Slack은 응답이 늦으면 같은 이벤트를 다시 보낸다).
export async function createClaim(
  periodId: string,
  input: {
    id?: string;
    memberId: string | null;
    // 청구인 명단 ID. 명단에 없는 사람이면 null이고 claimantName에 이름.
    claimantId: string | null;
    claimantName: string | null;
    date: string;
    detail: string;
    amount: number;
    bucket: string;
    bankAccount?: string | null;
    payMethod: PayMethod;
    slackLink?: string | null;
    note?: string | null;
    source: "NUT" | "Slack";
  },
) {
  const id = input.id ?? `claim-${crypto.randomUUID()}`;
  // Slack 양식에 적힌 항목 이름이 그 반기 항목과 맞으면 바로 잇는다('미분류'는 맞는 항목이 없어 비운다).
  const { budgetNodeId } = await resolveBudgetNode(prisma, periodId, { type: "expense", bucket: input.bucket });
  await prisma.nutClaim.upsert({
    where: { id },
    update: {},
    create: {
      id,
      periodId,
      memberId: input.memberId,
      claimantId: input.claimantId,
      claimantName: input.claimantId ? null : input.claimantName,
      date: new Date(`${input.date}T00:00:00Z`),
      detail: input.detail,
      amount: BigInt(Math.max(0, Math.round(input.amount))),
      bucket: input.bucket,
      budgetNodeId,
      bankAccount: input.bankAccount || null,
      prepaid: input.payMethod === "personal_card",
      payMethod: input.payMethod,
      slackLink: input.slackLink || null,
      note: input.note || null,
      status: "review",
      source: input.source,
    },
  });
  return id;
}

const currentClaimBucket = async (db: DbClient, claim: { budgetNodeId: string | null; bucket: string }) =>
  (await withCurrentBucket([claim], db))[0]!.bucket;

// 처리 흐름: 검토 중 → 승인 → 지급 완료. 반려하면 청구서를 지운다(사유 없이).
// 지급하면 같은 트랜잭션에서 회계에 지출로 기록한다.
export async function actOnClaim(
  id: string,
  action:
    | { type: "approve"; bucket?: string; budgetNodeId?: string }
    | { type: "reject" }
    | { type: "card"; payMethod: PayMethod }
    | { type: "taxInvoice"; value: boolean }
    | { type: "overseas"; value: boolean }
    | { type: "period"; periodId: string }
    | { type: "pay"; date: string; periodId?: string; bucket?: string; budgetNodeId?: string; teamId?: string | null; contractId?: string | null },
  reviewerMemberId: string,
) {
  return prisma.$transaction(async (tx) => {
    const claim = await tx.nutClaim.findUniqueOrThrow({ where: { id } });
    // 승인·지급하면서 예산 항목을 정할 수 있다(Slack 청구서는 '미분류'로 들어온다). 화면은 항목 id를 보낸다.
    // 안 고르면 이미 이은 항목(지금 이름) 또는 적힌 이름 그대로.
    const pickLink = async (periodId = claim.periodId) => {
      const picked: { bucket?: string; budgetNodeId?: string } = action.type === "approve" || action.type === "pay" ? action : {};
      if (picked.budgetNodeId || picked.bucket)
        return resolveBudgetNode(tx, periodId, { type: "expense", budgetNodeId: picked.budgetNodeId, bucket: picked.bucket });
      // 다른 반기 예산으로 지급하면 이은 항목 id는 못 쓰니 지금 이름으로 그 반기 항목을 찾는다.
      return resolveBudgetNode(tx, periodId, periodId === claim.periodId
        ? { type: "expense", budgetNodeId: claim.budgetNodeId, bucket: claim.bucket }
        : { type: "expense", bucket: await currentClaimBucket(tx, claim) });
    };
    const reviewed = { reviewedByMemberId: reviewerMemberId, reviewedAt: new Date() };
    if (action.type === "card") {
      // 결제 수단은 상태와 상관없이 고친다(Slack 양식에서 잘못 체크한 경우).
      await tx.nutClaim.update({ where: { id }, data: payMethodData(action.payMethod) });
    } else if (action.type === "taxInvoice") {
      await tx.nutClaim.update({ where: { id }, data: { taxInvoice: action.value } });
    } else if (action.type === "overseas") {
      await tx.nutClaim.update({ where: { id }, data: { overseas: action.value } });
    } else if (action.type === "period") {
      // 어느 반기 예산에서 나갈 돈인지 바꾼다. 같은 이름의 항목이 그 반기에 없으면 항목을 다시 고르게 비운다.
      if (claim.status === "paid") throw new ClaimStateError("이미 지급한 청구서는 거래 내역에서 예산을 바꾸세요.");
      const periodId = await resolvePeriodId(action.periodId, tx);
      const { node } = await resolveBudgetNode(tx, periodId, { type: "expense", bucket: await currentClaimBucket(tx, claim) });
      await tx.nutClaim.update({ where: { id }, data: { periodId, bucket: node?.name ?? "미분류", budgetNodeId: node?.id ?? null } });
    } else if (action.type === "approve") {
      if (claim.status !== "review") throw new ClaimStateError("검토 중인 청구서만 승인할 수 있습니다.");
      const { bucket, budgetNodeId } = await pickLink();
      await tx.nutClaim.update({ where: { id }, data: { status: "approved", bucket, budgetNodeId, rejectReason: null, ...reviewed } });
    } else if (action.type === "reject") {
      if (claim.status === "paid") throw new ClaimStateError("이미 지급한 청구서는 반려할 수 없습니다. 먼저 지급을 취소하세요.");
      await tx.nutClaim.delete({ where: { id } });
    } else {
      if (claim.status !== "review" && claim.status !== "approved")
        throw new ClaimStateError("검토 중이거나 승인된 청구서만 지급할 수 있습니다.");
      // 지난 임기 화면에서 지급하면 그 반기 예산으로 옮기면서 기록한다.
      const periodId = action.periodId ? await resolvePeriodId(action.periodId, tx) : claim.periodId;
      const { bucket, budgetNodeId, node } = await pickLink(periodId);
      if (periodId !== claim.periodId && !budgetNodeId) throw new ClaimStateError("지급하기 전에 예산 항목을 정하세요.");
      if (!budgetNodeId && bucket === "미분류") throw new ClaimStateError("지급하기 전에 예산 항목을 정하세요.");
      const entry = await insertLedgerEntry(tx, periodId, {
        date: action.date,
        type: "expense",
        bucket,
        budgetNodeId,
        detail: claim.detail,
        amount: toNumber(claim.amount),
        claimantId: claim.claimantId,
        claimant: claim.claimantName,
        note: null,
        source: "청구서",
        taxClass: node?.kind === "expense" ? node.taxClass : "tax_deductible_expense",
        teamId: action.teamId ?? null,
        contractId: action.contractId ?? null,
      });
      await tx.nutClaim.update({
        where: { id },
        data: { status: "paid", periodId, bucket, budgetNodeId, paidAt: new Date(), ledgerEntryId: entry.id, ...reviewed },
      });
    }
    return claim.periodId;
  });
}

// ---------- 프로젝트·운영팀 지원비 ----------
// 사용액·잔액·건수는 조회 때 내역에서 계산하므로 여기선 행만 쓴다.

export async function saveAccountingSummary(
  periodId: string,
  input: {
    id?: string;
    scope: "project" | "team";
    term?: "summer" | "regular" | "";
    name: string;
    supportBudget: number;
    technicalBudget: number;
    note?: string | null;
    // 프로젝트 팀의 DH 프로젝트(dh.past_projects.id). undefined면 그대로, null이면 연결을 푼다.
    pastProjectId?: string | null;
    // 예산을 예산안 설정으로 자동 계산. undefined면 그대로(새 팀은 프로젝트 팀이면 true).
    budgetAuto?: boolean;
  },
) {
  assertTeamProject(input.scope, input.pastProjectId);
  return prisma.$transaction(async (tx) => {
    if (input.pastProjectId) {
      await assertProjectExists(tx, input.pastProjectId);
      const taken = await tx.nutAccountingSummary.findFirst({
        where: { pastProjectId: input.pastProjectId, id: { not: input.id ?? "" } },
        select: { name: true },
      });
      if (taken) throw new ClaimStateError(`이 프로젝트에는 이미 팀 지원비('${taken.name}')가 있습니다.`);
    }
    if (input.id) {
      const before = await tx.nutAccountingSummary.findUniqueOrThrow({ where: { id: input.id } });
      await tx.nutAccountingSummary.update({
        where: { id: input.id },
        data: {
          name: input.name,
          term: input.scope === "project" ? (input.term ?? before.term) : "",
          supportBudget: BigInt(input.supportBudget),
          technicalBudget: BigInt(input.technicalBudget),
          note: input.note ?? null,
          pastProjectId: input.pastProjectId,
          budgetAuto: input.budgetAuto,
        },
      });
      return before.periodId;
    }
    await tx.nutAccountingSummary.create({
      data: {
        id: `accounting-${crypto.randomUUID()}`,
        periodId,
        scope: input.scope,
        term: input.scope === "project" ? (input.term ?? "regular") : "",
        name: input.name,
        supportBudget: BigInt(input.supportBudget),
        supportSpent: 0n,
        technicalBudget: BigInt(input.technicalBudget),
        technicalSpent: 0n,
        entryCount: 0,
        note: input.note ?? null,
        pastProjectId: input.pastProjectId ?? null,
        budgetAuto: input.budgetAuto ?? input.scope === "project",
      },
    });
    return periodId;
  });
}

export async function deleteAccountingSummary(id: string) {
  const summary = await prisma.nutAccountingSummary.findUniqueOrThrow({ where: { id } });
  const used = await prisma.nutLedgerEntry.count({ where: { teamId: id } });
  if (used) throw new ClaimStateError("거래가 연결된 팀은 지울 수 없습니다. 거래 내역에서 팀 연결을 먼저 바꾸세요.");
  await prisma.nutAccountingSummary.delete({ where: { id } });
  return summary.periodId;
}

type PreviousBudget = {
  id: string;
  label: string;
  operatingCohort: number;
  cash: number;
  closing: number;
  toCome: number;
  balances: Array<{ date: string; balance: number }>;
};

// 지난 반기의 지금 잔액과 '지금 기준 예상 잔액' — 잔금 줄 자동 연동. 지난 반기가 예산을 넘겨 쓰면 음수도 그대로 넘긴다.
// 반환 타입을 적어 getFinanceOverview의 재귀 추론을 끊는다.
// ponytail: 자동 연동이 이어진 반기만큼 거슬러 올라가 계산한다(2026-2h에서 끊긴다). 반기가 많이 쌓여 느려지면 마감한 반기 잔액을 저장한다.
async function previousBudget(periodId: string, viewer: FinanceViewer, db: DbClient): Promise<PreviousBudget> {
  const overview = await getFinanceOverview(periodId, { ...viewer, canEdit: false }, db);
  return {
    id: overview.period.id,
    label: overview.period.label,
    operatingCohort: overview.period.operatingCohort,
    cash: overview.currentCash,
    closing: Math.round(overview.projection.closing),
    toCome: overview.projection.incomeToCome,
    balances: overview.ledger.map((entry) => ({ date: entry.date, balance: entry.balance })),
  };
}

// 프로젝트 팀(budgetAuto)의 예산을 그 프로젝트 금액(계약)의 유형·인원과 예산안 설정으로 바꾼다(teamBudget).
export function autoTeamBudgets<
  T extends { scope: string; budgetAuto: boolean; pastProjectId: string | null; supportBudget: bigint; technicalBudget: bigint },
>(
  teams: T[],
  contracts: Array<{ pastProjectId: string | null; type: string; memberCount: number | null }>,
  values: Map<string, number>,
): Array<T & { computedBudget: boolean }> {
  const byProject = new Map(contracts.filter((c) => c.pastProjectId).map((c) => [c.pastProjectId!, c]));
  return teams.map((team) => {
    const contract = team.pastProjectId ? byProject.get(team.pastProjectId) : undefined;
    const budget =
      team.scope === "project" && team.budgetAuto && contract
        ? teamBudget(contract.type as "regular" | "vacation" | "side", contract.memberCount, values)
        : null;
    return budget
      ? { ...team, supportBudget: BigInt(budget.support), technicalBudget: BigInt(budget.technical), computedBudget: true }
      : { ...team, computedBudget: false };
  });
}

// 운영팀의 예산은 예산안의 그 팀 항목("대외협력팀 지원비")이다. 팀 행에 저장된 금액은 반기를 새로 만들 때 지난 반기
// 것이 복사돼 예산안(새 인원)과 어긋나므로, 맞는 항목이 없는 팀만 쓴다.
// 항목 이름 → 팀은 frontend nut/shared.tsx OPS_TEAM_BY_BUCKET과 같은 규칙이다.
const OPS_BUCKET_OF_TEAM: Record<string, string> = { 운영진: "운영팀 회의 지원비" };
export function opsTeamBudgets<T extends { scope: string; name: string; supportBudget: bigint; computedBudget: boolean }>(
  teams: T[],
  lines: Array<{ name: string; budget: number }>,
): T[] {
  const budgets = new Map(lines.map((line) => [line.name.trim(), line.budget]));
  return teams.map((team) => {
    const budget = team.scope === "team" ? budgets.get(OPS_BUCKET_OF_TEAM[team.name.trim()] ?? `${team.name.trim()} 지원비`) : undefined;
    return budget === undefined ? team : { ...team, supportBudget: BigInt(Math.round(budget)), computedBudget: true };
  });
}

// DH 프로젝트 id → 썸네일 URL.
async function incomeThumbnails(db: DbClient, pastProjectIds: string[]) {
  if (!pastProjectIds.length) return new Map<string, string>();
  const [projects, urls] = await Promise.all([
    db.pastProject.findMany({ where: { id: { in: pastProjectIds } }, select: { id: true, notionPageId: true } }),
    projectThumbnails().catch((error) => {
      console.error("[nut] 프로젝트 썸네일을 읽지 못했습니다", error);
      return new Map<string, string>();
    }),
  ]);
  return new Map(
    projects.flatMap((project) => {
      const url = project.notionPageId ? urls.get(project.notionPageId.replace(/-/g, "")) : undefined;
      return url ? [[project.id, url] as [string, string]] : [];
    }),
  );
}

// ---------- 반기 ----------

// 새 반기는 이전 반기의 예산 구조·변수·운영팀 목록을 복사해서 시작한다(실제 지출은 0).
// 기초 잔액은 0이다. 이전 반기 잔액은 새 반기에 '잔금' 수입(잔금 인계)으로 들어온다(19기의 '26-1 잔금'처럼).
// carryOver(보통 이전 반기의 예상 잔액)를 주면 그 잔금 줄의 계획 금액으로 쓴다(carryOverLine).
// 일회성(once) 항목과, 하위 항목이 모두 일회성이라 비게 되는 상위 항목은 복사하지 않는다.
// 종료 표시는 반기마다 새로 정하므로 복사하지 않고, 정기 지출(회당 금액 × 횟수)은 다음 반기도 같을 테니 복사한다.
export async function createPeriod(input: {
  id: string;
  label: string;
  start: string;
  end: string;
  copyFromId: string;
  carryOver?: number;
}) {
  return prisma.$transaction(async (tx) => {
    const source = await tx.nutFinancePeriod.findUniqueOrThrow({ where: { id: input.copyFromId } });
    const start = new Date(`${input.start}T00:00:00Z`);
    await tx.nutFinancePeriod.create({
      data: {
        id: input.id,
        label: input.label,
        operatingCohort: source.operatingCohort + 1,
        periodStart: start,
        periodEnd: new Date(`${input.end}T00:00:00Z`),
        asOf: start,
        fiscalYearLabel: source.fiscalYearLabel,
        fiscalYearStart: source.fiscalYearStart,
        fiscalYearEnd: source.fiscalYearEnd,
        openingCash: 0n,
        currentCash: 0n,
        incomeBudget: source.incomeBudget,
      },
    });
    const [parameters, sourceNodes, teams, incomeLines, incomeGroups] = await Promise.all([
      tx.nutBudgetParameter.findMany({ where: { periodId: source.id } }),
      tx.nutBudgetNode.findMany({ where: { periodId: source.id, active: true } }),
      tx.nutAccountingSummary.findMany({ where: { periodId: source.id, scope: "team" } }),
      tx.nutIncomeLine.findMany({ where: { periodId: source.id }, orderBy: { sortOrder: "asc" } }),
      tx.nutIncomeGroup.findMany({ where: { periodId: source.id } }),
    ]);
    // 설정은 기수에 묶이지 않으므로(운영/신입 기수) 그대로 복사하고, 항목 이름의 기수·학기만 한 칸 민다.
    await tx.nutBudgetParameter.createMany({ data: parameters.map((parameter) => ({ ...parameter, periodId: input.id })) });
    const nodes = nodesToCarry(sourceNodes);
    const newIds = new Map(nodes.map((node) => [node.id, `budget-node-${crypto.randomUUID()}`]));
    await tx.nutBudgetNode.createMany({
      data: nodes.map((node) => ({
        ...node,
        name: toQuarterTerms(advanceNames(node.name)),
        note: node.note ? toQuarterTerms(advanceNames(node.note)) : null,
        id: newIds.get(node.id)!,
        parentId: node.parentId ? (newIds.get(node.parentId) ?? null) : null,
        periodId: input.id,
        spent: 0n,
        closed: false,
      })),
    });
    await tx.nutAccountingSummary.createMany({
      data: teams.map((team) => ({
        ...team,
        id: `accounting-${crypto.randomUUID()}`,
        periodId: input.id,
        pastProjectId: null,
        supportSpent: 0n,
        technicalSpent: 0n,
        entryCount: 0,
      })),
    });
    const groupIds = new Map(incomeGroups.map((group) => [group.id, `income-group-${crypto.randomUUID()}`]));
    await tx.nutIncomeGroup.createMany({
      data: incomeGroups.map((group) => ({ ...group, id: groupIds.get(group.id)!, periodId: input.id, closed: false })),
    });
    const fines = incomeLines.find((line) => line.name.includes("벌금"));
    const copied = incomeLines.map((line) => ({
      ...line,
      groupId: line.groupId ? (groupIds.get(line.groupId) ?? null) : null,
      // 벌금 줄은 이름을 새 임기의 쿼터로 정한다(예전 이름이 어떻든). 벌금 줄이 여럿이면 첫 줄만 — 이름이 겹치면 수입을 두 번 센다.
      name: line === fines ? finesLineName(input.id) : advanceNames(line.name),
      id: `income-${crypto.randomUUID()}`,
      periodId: input.id,
      actual: 0n,
      closed: false,
    }));
    const carry = input.carryOver === undefined ? null : carryOverLine(copied.map((line) => line.name), source, input.carryOver);
    if (carry) {
      const found = copied.find((line) => line.name === carry.name);
      // 잔금 줄은 이 반기의 예상 잔액과 계속 잇는다(새 반기 화면에서 손으로 고치면 연동이 풀린다).
      if (found) Object.assign(found, { budget: BigInt(carry.budget), note: null, carryAuto: true });
      else
        copied.push({
          id: `income-${crypto.randomUUID()}`,
          periodId: input.id,
          name: carry.name,
          budget: BigInt(carry.budget),
          actual: 0n,
          sortOrder: 0,
          note: null,
          taxClass: "taxable_gain",
          closed: false,
          carryAuto: true,
          groupId: groupIds.get(incomeGroups.find((group) => group.kind === "carry")?.id ?? "") ?? null,
        });
    }
    await tx.nutIncomeLine.createMany({ data: copied });
    await syncBudgetRollups(tx, input.id);
    return input.id;
  });
}

// 이전 반기 잔액은 새 반기의 '잔금' 수입 줄(예: 2026-2h → '26-2 잔금')로 계획한다. 기초 잔액(openingCash)은 0 그대로 —
// 잔금은 인계될 때 수입으로 기록되므로 기초 잔액에도 넣으면 두 번 세게 된다.
// 이미 복사된 잔금 줄이 있으면 그 줄의 계획 금액을 바꾸고, 없으면 새로 만든다.
export function carryOverLine(names: string[], source: { id: string; label: string }, amount: number) {
  const name = names.find((item) => item.includes("잔금")) ?? `${source.id.slice(2, 4)}-${source.id.slice(5, 6)} 잔금`;
  const budget = Math.max(0, Math.round(amount));
  return { name, budget, note: `${source.label} 예상 잔액에서 이월(${budget.toLocaleString("ko-KR")}원)` };
}

export function nodesToCarry<T extends { id: string; parentId: string | null; billing: string }>(nodes: T[]) {
  const children = new Map<string | null, T[]>();
  nodes.forEach((node) => children.set(node.parentId, [...(children.get(node.parentId) ?? []), node]));
  const kept = new Set<string>();
  const keep = (node: T): boolean => {
    if (node.billing === "once") return false;
    const below = children.get(node.id) ?? [];
    // 모든 자식을 먼저 확인한다(some은 중간에 멈춘다).
    const keptBelow = below.map(keep).filter(Boolean).length;
    const result = !below.length || keptBelow > 0;
    if (result) kept.add(node.id);
    return result;
  };
  (children.get(null) ?? []).forEach(keep);
  return nodes.filter((node) => kept.has(node.id));
}

// ---------- 환급 계좌 ----------

// 청구인의 환급 계좌: 명단 ID로 먼저, 없으면 Slack 이메일로 찾는다.
export async function findRefundAccount(personId: string | null | undefined, email: string | null | undefined) {
  if (personId) {
    const byPerson = await prisma.nutRefundAccount.findUnique({ where: { personId } });
    if (byPerson) return byPerson;
  }
  return email ? prisma.nutRefundAccount.findUnique({ where: { email: email.toLowerCase() } }) : null;
}

type RefundAccountInput = { personId?: string | null; name: string; cohort?: string | null; email?: string | null; bankAccount: string };

// 계좌 주인: 그핵드인 페이지 ID → 이름+기수 → 이메일 → 이름(동명이인은 오늘 기준) 순으로 명단에서 찾는다.
async function refundOwner(input: RefundAccountInput) {
  if (input.personId) {
    const id = await directoryIdForPage(input.personId);
    if (id) return id;
  }
  const cohort = input.cohort?.replace(/[^0-9]/g, "");
  if (cohort) {
    const hits = await prisma.peopleDirectory.findMany({
      where: { nameNormalized: normalizeName(input.name), cohortNormalized: cohort },
      select: { id: true },
    });
    if (hits.length === 1) return hits[0]!.id;
  }
  if (input.email) {
    const email = input.email.toLowerCase();
    const member = await prisma.member.findUnique({ where: { email }, select: { claimedPersonEntry: { select: { id: true } } } });
    if (member?.claimedPersonEntry) return member.claimedPersonEntry.id;
    const known = await prisma.peopleDirectory.findMany({ where: { knownEmail: email }, select: { id: true } });
    if (known.length === 1) return known[0]!.id;
  }
  return findPersonId(input.name, new Date());
}

async function refundData(input: RefundAccountInput) {
  const personId = await refundOwner(input);
  return {
    personId,
    // 명단에 없는 사람만 이름·기수를 남긴다.
    name: personId ? null : input.name,
    cohort: personId ? null : input.cohort || null,
    email: input.email ? input.email.toLowerCase() : null,
    bankAccount: input.bankAccount,
  };
}

export async function saveRefundAccount(input: RefundAccountInput & { id?: string }) {
  const data = await refundData(input);
  if (input.id) await prisma.nutRefundAccount.update({ where: { id: input.id }, data });
  else await prisma.nutRefundAccount.create({ data: { id: `refund-${crypto.randomUUID()}`, ...data } });
}

export async function deleteRefundAccount(id: string) {
  await prisma.nutRefundAccount.delete({ where: { id } });
}

// '모두 저장': 새 계좌 여러 개를 한 번에 만든다(하나라도 실패하면 아무것도 안 만든다).
export async function createRefundAccounts(inputs: RefundAccountInput[]) {
  const rows = await Promise.all(inputs.map(async (input) => ({ id: `refund-${crypto.randomUUID()}`, ...(await refundData(input)) })));
  await prisma.nutRefundAccount.createMany({ data: rows });
}

// 기수 통째로 지우기. 화면이 보여준 행만 지운다.
export async function deleteRefundAccounts(ids: string[]) {
  await prisma.nutRefundAccount.deleteMany({ where: { id: { in: ids } } });
}

// ---------- 수입 계획 ----------
// 실제 수입은 조회 때 같은 이름의 회계 수입에서 계산한다. 이름을 바꾸면 그 이름으로 기록된 수입도 같이 바꾼다.

export async function saveIncomeLine(
  periodId: string,
  input: { id?: string; name: string; budget: number; note?: string | null; closed?: boolean; carryAuto?: boolean; groupId?: string },
) {
  return prisma.$transaction(async (tx) => {
    if (input.groupId && !(await tx.nutIncomeGroup.findFirst({ where: { id: input.groupId, periodId } })))
      throw new ApiError("BAD_REQUEST", "이 반기의 대분류가 아닙니다.");
    if (input.id) {
      const before = await tx.nutIncomeLine.findUniqueOrThrow({ where: { id: input.id } });
      await tx.nutIncomeLine.update({
        where: { id: input.id },
        data: {
          name: input.name,
          budget: BigInt(input.budget),
          note: input.note ?? null,
          closed: input.closed,
          carryAuto: input.carryAuto,
        },
      });
      if (before.name !== input.name)
        await tx.nutLedgerEntry.updateMany({
          where: { periodId: before.periodId, type: "income", bucket: before.name },
          data: { bucket: input.name },
        });
      return before.periodId;
    }
    const last = await tx.nutIncomeLine.findFirst({ where: { periodId }, orderBy: { sortOrder: "desc" } });
    await tx.nutIncomeLine.create({
      data: {
        id: `income-${crypto.randomUUID()}`,
        periodId,
        name: input.name,
        budget: BigInt(input.budget),
        actual: 0n,
        sortOrder: (last?.sortOrder ?? 0) + 1,
        note: input.note ?? null,
        taxClass: "taxable_gain",
        closed: input.closed ?? false,
        carryAuto: input.carryAuto ?? false,
        groupId: input.groupId ?? null,
      },
    });
    return periodId;
  });
}

export async function reorderIncomeLines(ids: string[]) {
  return prisma.$transaction(async (tx) => {
    const lines = await tx.nutIncomeLine.findMany({ where: { id: { in: ids } } });
    if (!lines.length || lines.length !== ids.length) throw new ApiError("BAD_REQUEST", "정렬할 항목을 찾을 수 없습니다.");
    if (lines.some((line) => line.groupId !== lines[0]!.groupId || line.periodId !== lines[0]!.periodId))
      throw new ApiError("BAD_REQUEST", "같은 대분류의 항목만 정렬할 수 있습니다.");
    await Promise.all(ids.map((id, index) => tx.nutIncomeLine.update({ where: { id }, data: { sortOrder: index + 1 } })));
    return lines[0]!.periodId;
  });
}

// ---------- 수입 계획: 대분류 ----------

/** 줄마다 대분류를 정한다. 저장된 대분류가 없으면(계약에서 자동으로 생긴 줄 등) 프로젝트 줄은 프로젝트 수입, 나머지는 마지막 대분류. */
export function placeIncomeLines<T extends { name: string; groupId: string | null }>(
  lines: T[],
  groups: Array<{ id: string; closed: boolean; kind: string | null }>,
) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const project = groups.find((group) => group.kind === "project");
  return lines.map((line) => {
    const group = byId.get(line.groupId ?? "") ?? (groupQuarter(line.name) ? project : undefined) ?? groups.at(-1);
    return { ...line, groupId: group?.id ?? null, closedByParent: group?.closed ?? false };
  });
}

export async function createIncomeGroup(periodId: string, name: string) {
  const last = await prisma.nutIncomeGroup.findFirst({ where: { periodId }, orderBy: { sortOrder: "desc" } });
  await prisma.nutIncomeGroup.create({
    data: { id: `income-group-${crypto.randomUUID()}`, periodId, name, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  return periodId;
}

export async function updateIncomeGroup(id: string, data: { name?: string; closed?: boolean }) {
  return (await prisma.nutIncomeGroup.update({ where: { id }, data })).periodId;
}

export async function reorderIncomeGroups(ids: string[]) {
  return prisma.$transaction(async (tx) => {
    const groups = await tx.nutIncomeGroup.findMany({ where: { id: { in: ids } } });
    if (!groups.length || groups.length !== ids.length || groups.some((group) => group.periodId !== groups[0]!.periodId))
      throw new ApiError("BAD_REQUEST", "정렬할 대분류를 찾을 수 없습니다.");
    await Promise.all(ids.map((id, index) => tx.nutIncomeGroup.update({ where: { id }, data: { sortOrder: index + 1 } })));
    return groups[0]!.periodId;
  });
}

/** 대분류를 예산에서 뺀다. 아래 줄도 같이 빠지고, 기록된 수입 거래는 남는다. */
export async function deleteIncomeGroup(id: string) {
  return prisma.$transaction(async (tx) => {
    const group = await tx.nutIncomeGroup.findUniqueOrThrow({ where: { id } });
    if (group.kind === "project") throw new ApiError("BAD_REQUEST", "프로젝트 수입은 프로젝트 탭과 이어져 있어 뺄 수 없어요.");
    await tx.nutIncomeLine.deleteMany({ where: { groupId: id } });
    await tx.nutIncomeGroup.delete({ where: { id } });
    return group.periodId;
  });
}

// ---------- 수입 계획: 더미 프로젝트 ----------
// 프로젝트 수입 줄 이름('26-W 방학 프로젝트')에만 붙는다. 실제 프로젝트(계약)를 이으면 지운다.

export async function saveIncomePlaceholder(
  periodId: string,
  input: { id?: string; groupName: string; name: string; amount: number },
) {
  if (!groupQuarter(input.groupName))
    throw new ApiError("BAD_REQUEST", "더미 프로젝트는 프로젝트 수입(정규·비정규·방학)에만 넣을 수 있습니다.");
  const data = { groupName: input.groupName, name: input.name, amount: BigInt(input.amount) };
  if (input.id) return (await prisma.nutIncomePlaceholder.update({ where: { id: input.id }, data })).periodId;
  const last = await prisma.nutIncomePlaceholder.findFirst({
    where: { periodId, groupName: input.groupName },
    orderBy: { sortOrder: "desc" },
  });
  await prisma.nutIncomePlaceholder.create({
    data: { id: `placeholder-${crypto.randomUUID()}`, periodId, ...data, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  return periodId;
}

export async function deleteIncomePlaceholder(id: string) {
  return (await prisma.nutIncomePlaceholder.delete({ where: { id } })).periodId;
}

export async function deleteIncomeLine(id: string) {
  const line = await prisma.nutIncomeLine.delete({ where: { id } });
  return line.periodId;
}
