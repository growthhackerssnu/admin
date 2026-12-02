import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { computeInsight, latestInsight } from "@/dh/lib/humanReview/insights";
import { currentSeason, salesSettingsOf } from "@/dh/lib/crm/sales";
import { formatDate, todayKst } from "@/dh/lib/crm/engagement";
import { prisma } from "@/lib/prisma";

// 분기 회고(src/dh/lib/humanReview/insights.ts).
//   GET  → 가장 최근 분석
//   POST → 지금까지 보낸 메시지로 다시 분석(대외협력팀장). 매 분기 첫날에는 크론이 자동으로 돌린다.
const serialize = (row: Awaited<ReturnType<typeof latestInsight>>) =>
  row && { id: row.id, season: row.season, sent: row.sent, replied: row.replied, features: row.features, weights: row.weights, createdAt: row.createdAt.toISOString() };

export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  return { body: { data: serialize(await latestInsight()) } };
});

export const POST = withListupApiHandler(async (_req, { member }) => {
  requireExternalLead(member);
  const settings = salesSettingsOf(await prisma.salesSetting.findUnique({ where: { id: "default" } }));
  const row = await computeInsight(currentSeason(formatDate(todayKst(new Date()))!, settings));
  return { status: 201, body: { data: serialize(row) } };
});
