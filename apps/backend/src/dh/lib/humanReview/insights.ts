import { prisma } from "@/lib/prisma";
import {
  assignmentWeights,
  featureTable,
  recommendationScore,
  type CompanyFacts,
  type SentFacts,
} from "./insightStats";

// 분기 회고: 대협봇으로 보낸 메시지 중 답장이 온 곳의 특징을 매 분기 다시 계산해
//   ① 배정 순서(기업 추천) — 의미 있는 기업 특징의 가중치가 높은 후보부터
//   ② 메시지 초안 생성 — 답장이 온 메시지 몇 개를 참고 예시로
// 에 반영한다. 계산 규칙은 insightStats.ts. 결과는 dh.outreach_insights에 분기마다 쌓인다.

const EXAMPLES = 3;

/** 답장 = 결과가 논의 중·수주·거절(답은 왔음)이거나, 컨택이 논의 이상으로 갔거나 우선순위(회신 있음)가 붙은 것. */
function repliedOf(o: { outcomeStatus: string | null; company: { engagements: { stage: string | null; priority: string | null }[] } }) {
  return (
    (!!o.outcomeStatus && o.outcomeStatus !== "pending" && o.outcomeStatus !== "unresolved") ||
    o.company.engagements.some((e) => ["discussing", "won", "completed"].includes(e.stage ?? "") || (!!e.priority && e.priority !== "-"))
  );
}

async function loadSent() {
  const rows = await prisma.outreach.findMany({
    where: { sentMessages: { some: {} } },
    select: {
      id: true,
      outcomeStatus: true,
      company: {
        select: {
          industryCodes: true,
          product: true,
          engagements: { select: { stage: true, priority: true } },
          candidates: { select: { originCollectedCompany: { select: { summary: true, item: { select: { source: { select: { name: true } } } } } } } },
        },
      },
      recipientContact: { select: { title: true } },
      recipientEndpoint: { select: { channel: true } },
      sentMessages: { orderBy: { sentAt: "asc" }, take: 1, select: { sentAt: true } },
    },
  });
  return rows.map((o) => {
    const origin = o.company.candidates[0]?.originCollectedCompany;
    return {
      outreachId: o.id,
      sentAt: o.sentMessages[0]!.sentAt,
      facts: {
        replied: repliedOf(o),
        source: origin?.item.source.name ?? null,
        industryCodes: o.company.industryCodes,
        summary: origin?.summary ?? o.company.product ?? "",
        recipientTitle: o.recipientContact?.title ?? null,
        channel: o.recipientEndpoint?.channel ?? null,
        sentAt: o.sentMessages[0]!.sentAt,
      } satisfies SentFacts,
    };
  });
}

/** 지금까지 보낸 메시지로 분석해 한 줄 저장한다. 매 분기 시작에 크론이 부른다. */
export async function computeInsight(season: string) {
  const sent = await loadSent();
  const facts = sent.map((s) => s.facts);
  const replied = facts.filter((f) => f.replied).length;
  const table = featureTable(facts);
  const weights = assignmentWeights(table, sent.length ? replied / sent.length : 0);
  // 예시는 최근 답장부터(문체·제안 각도가 지금 양식에 가깝다).
  const examples = sent.filter((s) => s.facts.replied).sort((a, b) => +b.sentAt - +a.sentAt).slice(0, EXAMPLES).map((s) => s.outreachId);
  return prisma.outreachInsight.create({
    data: { season, sent: sent.length, replied, features: table, weights, exampleOutreachIds: examples },
  });
}

export async function latestInsight() {
  return prisma.outreachInsight.findFirst({ orderBy: { createdAt: "desc" } });
}

/** 배정 순서: 최근 분석의 가중치로 점수를 매겨 높은 순, 같으면 먼저 들어온 순. 가중치가 없으면 들어온 순 그대로. */
export async function rankForAssignment<T extends { id: string; createdAt: Date; facts: CompanyFacts }>(rows: T[]): Promise<T[]> {
  const weights = ((await latestInsight())?.weights ?? {}) as Record<string, number>;
  if (!Object.keys(weights).length) return rows;
  const score = new Map(rows.map((r) => [r.id, recommendationScore(r.facts, weights)]));
  return [...rows].sort((a, b) => score.get(b.id)! - score.get(a.id)! || +a.createdAt - +b.createdAt || a.id.localeCompare(b.id));
}

/** 초안 생성 참고 예시: 답장이 온 메시지 본문(기업 이름은 지운다 — 다른 기업 사실을 옮겨 쓰지 않게). */
export async function repliedExamples(excludeCompanyId: string) {
  const insight = await latestInsight();
  if (!insight?.exampleOutreachIds.length) return [];
  const rows = await prisma.outreach.findMany({
    where: { id: { in: insight.exampleOutreachIds }, companyId: { not: excludeCompanyId } },
    select: { company: { select: { name: true } }, sentMessages: { orderBy: { sentAt: "asc" }, take: 1, select: { subjectSnapshot: true, bodySnapshot: true } } },
  });
  return rows.flatMap((r) => {
    const m = r.sentMessages[0];
    if (!m) return [];
    const hide = (text: string) => text.split(r.company.name).join("[기업]");
    return [{ subject: m.subjectSnapshot ? hide(m.subjectSnapshot) : null, body: hide(m.bodySnapshot).slice(0, 2500) }];
  });
}
