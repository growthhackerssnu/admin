import { NonRetriableError } from "inngest";
import { prisma } from "@/lib/prisma";
import { slackApi } from "@/hr/lib/slack";
import { pickSenderRow } from "@/dh/lib/humanReview/messageTemplateStore";
import { loadOperatingCohort } from "@/pr/site";
import type { AiCallMetric } from "./localObservability";

// Gemini 호출마다 사용량을 dh.ai_usage_events에 남긴다. 기록 실패가 조사 작업을
// 멈추면 안 되므로 기다리지 않고 오류는 로그만 남긴다. 기록 뒤 월 한도 50% 알림을 확인한다.
export function recordAiUsage(operation: string, metric: AiCallMetric) {
  void prisma.aiUsageEvent
    .create({
      data: {
        model: metric.model,
        operation,
        status: metric.status,
        inputTokens: metric.inputTokens ?? 0,
        outputTokens: metric.outputTokens ?? 0,
        webSearchCalls: metric.webSearchCallCount ?? 0,
        durationMs: metric.durationMs,
      },
    })
    .then(
      () => alertIfHalfUsed().catch((error) => console.error("[ai-usage] limit alert failed", error)),
      (error) => console.error("[ai-usage] record failed", error),
    );
}

export type AiUsageTotal = {
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  webSearchCalls: number;
};

// 관리자 비용 화면(portal)은 dh 테이블을 직접 읽지 않고 이 함수로 합계만 받는다.
export async function summarizeAiUsage(since: Date, until: Date) {
  const rows = await prisma.aiUsageEvent.groupBy({
    by: ["model"],
    where: { createdAt: { gte: since, lt: until } },
    _count: { _all: true },
    _sum: { inputTokens: true, outputTokens: true, webSearchCalls: true },
  });
  return rows.map(
    (row): AiUsageTotal => ({
      model: row.model,
      calls: row._count._all,
      inputTokens: row._sum.inputTokens ?? 0,
      outputTokens: row._sum.outputTokens ?? 0,
      webSearchCalls: row._sum.webSearchCalls ?? 0,
    }),
  );
}

// 사용량 기록을 처음 시작한 시각. 화면이 "언제부터의 값인지" 보여주는 데 쓴다.
export async function firstAiUsageAt() {
  const first = await prisma.aiUsageEvent.findFirst({
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  });
  return first?.createdAt ?? null;
}

export function envRate(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

// 리스트업 로컬 관측(localObservability.ts)과 같은 변수 이름을 쓴다. 비용 화면과 월 한도가
// 같은 단가·같은 식으로 계산해야 화면의 LLM 금액과 한도 판정이 어긋나지 않는다.
// 조사 1건당 LLM 비용(USD) 추정: 최근 days일 Gemini 사용량 비용 ÷ 그 기간에 끝난 회사 조사 수.
// 대협봇의 Gemini 호출은 거의 다 회사 조사라 이것으로 단가를 본다. 끝난 조사가 없으면 null.
export async function researchUnitCostUsd(days = 30, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const [usage, finished] = await Promise.all([
    summarizeAiUsage(since, now),
    prisma.researchTask.count({
      where: { type: "company_research", pipeline: "human_review", status: "succeeded", finishedAt: { gte: since } },
    }),
  ]);
  const rates = llmRates();
  const cost = usage.reduce((sum, row) => sum + llmCostUsd(row, rates), 0);
  return { unitUsd: finished ? cost / finished : null, finished, costUsd: cost, days };
}

export function llmRates() {
  return {
    llmInputPerMillionUsd: envRate("LISTUP_INPUT_COST_PER_MILLION_USD", 0.3),
    llmOutputPerMillionUsd: envRate("LISTUP_OUTPUT_COST_PER_MILLION_USD", 2.5),
    llmWebSearchCallUsd: envRate("LISTUP_WEB_SEARCH_CALL_COST_USD", 0.014),
  };
}

export function llmCostUsd(
  usage: Pick<AiUsageTotal, "inputTokens" | "outputTokens" | "webSearchCalls">,
  rates = llmRates(),
) {
  return (
    (usage.inputTokens / 1_000_000) * rates.llmInputPerMillionUsd +
    (usage.outputTokens / 1_000_000) * rates.llmOutputPerMillionUsd +
    usage.webSearchCalls * rates.llmWebSearchCallUsd
  );
}

// ---------- 월 사용 한도 ----------
// 한도는 dh.ai_usage_settings 한 행(id="dh")에 있고 관리자 [비용] 탭에서 바꾼다.
// 월은 비용 화면과 같은 UTC 달력 월이다.

const SETTING_ID = "dh";
const COSTS_URL = "https://admin.ghsnu.com/admin/costs";
const ALERT_RATIO = 0.5;
// 알림 받는 직책: 총무, 대외협력 팀장.
const ALERT_ROLES = ["treasurer", "external_lead"] as const;

export const utcMonthStart = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

const usd = (value: number) => `$${value.toFixed(2)}`;

// inngest가 재시도하지 않게 NonRetriableError를 잇는다 — 한도는 다시 해도 안 풀린다.
export class LlmLimitExceededError extends NonRetriableError {
  constructor(limitUsd: number) {
    super(
      `이번 달 LLM 사용 한도(${usd(limitUsd)})에 도달해 호출을 멈췄습니다. 관리자 [비용] 탭에서 한도를 올릴 수 있습니다.`,
    );
    this.name = "LlmLimitExceededError";
  }
}

type LlmLimit = {
  month: string;
  limitUsd: number | null;
  alertedMonth: string | null;
  spentUsd: number;
};

// 순수 판정: 한도에 닿았나(호출 차단), 50%를 넘었고 이번 달 아직 안 알렸나(알림).
export function llmLimitState({ spentUsd, limitUsd, alertedMonth, month }: LlmLimit) {
  return {
    blocked: limitUsd !== null && spentUsd >= limitUsd,
    shouldAlert:
      limitUsd !== null &&
      limitUsd > 0 &&
      spentUsd >= limitUsd * ALERT_RATIO &&
      alertedMonth !== month,
  };
}

export async function getLlmLimit(now = new Date()): Promise<LlmLimit> {
  const [setting, usage] = await Promise.all([
    prisma.aiUsageSetting.findUnique({ where: { id: SETTING_ID } }),
    summarizeAiUsage(utcMonthStart(now), now),
  ]);
  return {
    month: now.toISOString().slice(0, 7),
    limitUsd: setting?.monthlyLimitUsd ?? null,
    alertedMonth: setting?.alertedMonth ?? null,
    spentUsd: usage.reduce((sum, row) => sum + llmCostUsd(row), 0),
  };
}

// 호출마다 합계 쿼리를 돌리지 않게 1분 캐시한다.
// ponytail: 인스턴스별 메모리 캐시라 여러 인스턴스가 동시에 돌면 최대 1분치 호출만큼 한도를 넘을 수 있다.
let cached: { at: number; value: Promise<LlmLimit> } | undefined;
function cachedLlmLimit() {
  if (!cached || Date.now() - cached.at > 60_000) {
    const value = getLlmLimit();
    cached = { at: Date.now(), value };
    value.catch(() => {
      if (cached?.value === value) cached = undefined;
    });
  }
  return cached.value;
}

// 모든 Gemini 호출 직전에 부른다(gemini.ts).
export async function assertLlmWithinLimit() {
  const limit = await cachedLlmLimit();
  if (llmLimitState(limit).blocked) throw new LlmLimitExceededError(limit.limitUsd!);
}

export async function setLlmMonthlyLimit(limitUsd: number | null) {
  // 한도를 바꾸면 새 한도 기준으로 다시 50% 알림을 보낼 수 있게 알림 기록을 비운다.
  await prisma.aiUsageSetting.upsert({
    where: { id: SETTING_ID },
    create: { id: SETTING_ID, monthlyLimitUsd: limitUsd },
    update: { monthlyLimitUsd: limitUsd, alertedMonth: null },
  });
  cached = undefined;
}

async function alertIfHalfUsed() {
  const limit = await cachedLlmLimit();
  if (!llmLimitState(limit).shouldAlert) return;
  // 조건부 UPDATE로 이번 달 알림 표시를 먼저 차지한 호출만 보낸다(동시 호출·여러 인스턴스 중복 방지).
  const marked = await prisma.aiUsageSetting.updateMany({
    where: {
      id: SETTING_ID,
      monthlyLimitUsd: limit.limitUsd,
      OR: [{ alertedMonth: null }, { alertedMonth: { not: limit.month } }],
    },
    data: { alertedMonth: limit.month },
  });
  limit.alertedMonth = limit.month;
  if (!marked.count) return;

  const text = `:warning: 이번 달 LLM(Gemini) 사용액이 한도의 50%를 넘었습니다: ${usd(limit.spentUsd)} / ${usd(limit.limitUsd!)}\n한도에 닿으면 LLM 호출이 멈춥니다. <${COSTS_URL}|관리자 [비용] 탭에서 보기>`;
  let sent = 0;
  for (const email of await alertRecipients()) {
    const found = (await slackApi("users.lookupByEmail", { email })) as { user?: { id?: string } };
    if (found.user?.id && (await slackApi("chat.postMessage", { channel: found.user.id, text })).ok) sent += 1;
  }
  // 한 명에게도 못 보냈으면(토큰 없음·슬랙 오류) 표시를 되돌린다 — 화면에 "알림을 보냈습니다"가 거짓으로 뜨지 않고 다음 호출이 다시 보낸다.
  if (!sent) {
    console.error("[ai-usage] 50% 알림을 아무에게도 보내지 못했습니다");
    await prisma.aiUsageSetting.updateMany({ where: { id: SETTING_ID, alertedMonth: limit.month }, data: { alertedMonth: null } });
    limit.alertedMonth = null;
    cached = undefined;
  }
}

// 운영 기수의 총무·대외협력 팀장(acting). 그 기수에 없으면 가장 최근 기수의 해당 직책.
async function alertRecipients() {
  const [rows, operating] = await Promise.all([
    prisma.memberOpsRole.findMany({
      where: { opsRole: { in: [...ALERT_ROLES] }, member: { active: true, role: "acting" } },
      orderBy: { cohort: { sort: "desc", nulls: "last" } },
      select: { opsRole: true, cohort: true, member: { select: { email: true } } },
    }),
    loadOperatingCohort(prisma),
  ]);
  const emails = ALERT_ROLES.flatMap(
    (role) => pickSenderRow(rows.filter((row) => row.opsRole === role), operating)?.member.email ?? [],
  );
  return [...new Set(emails)];
}
