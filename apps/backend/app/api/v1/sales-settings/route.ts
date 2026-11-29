import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { parseInput } from "@/dh/lib/crm/engagement";
import { parseSeason } from "@/dh/lib/crm/notionPipelineMap";
import { salesSettingsOf } from "@/dh/lib/crm/sales";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

const input = z
  .object({
    followUpDays: z.number().int().min(1).max(30),
    regularTarget: z.number().int().min(0).max(50),
    vacationTarget: z.number().int().min(0).max(50),
    kickoffs: z
      .record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "킥오프 날짜는 YYYY-MM-DD"))
      .refine((v) => Object.keys(v).every((k) => parseSeason(k)), "시즌은 27-1Q처럼 적습니다."),
  })
  .strict();

// GET /sales-settings — 수주 관리 설정(팔로업 간격·시즌 목표·시즌별 킥오프). 행이 없으면 기본값.
export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  return { body: successBody(salesSettingsOf(await prisma.salesSetting.findUnique({ where: { id: "default" } }))) };
});

// PUT /sales-settings — 대협 설정에서 바꾼다. 대외협력 팀장·관리자만. 마지막에 저장한 값이 남는다.
export const PUT = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const data = parseInput(input, await req.json().catch(() => null), "수주 관리 설정을 다시 확인해주세요.");
  const value = { ...data, kickoffs: data.kickoffs as Prisma.InputJsonValue, changedById: member.id };
  const row = await prisma.salesSetting.upsert({ where: { id: "default" }, create: { id: "default", ...value }, update: value });
  return { body: successBody(salesSettingsOf(row)) };
});
