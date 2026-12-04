import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  changeEngagementStage,
  engagementInclude,
  memberNames,
  ownerIdsOf,
  parseDate,
  parseInput,
  serializeEngagement,
  stageInputOf,
} from "@/dh/lib/crm/engagement";
import { salesColumns, salesColumnStage } from "@/dh/lib/crm/notionPipelineMap";
import { lostReasons, lostStatusText } from "@/dh/lib/crm/sales";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";
import { scheduleRecontact } from "@/dh/lib/crm/recontactReminder";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const input = z
  .object({
    column: z.enum(salesColumns),
    nextAction: z.string().trim().max(500).nullable().optional(),
    nextActionDueDate: date.nullable().optional(),
    meetingAt: z.string().datetime({ offset: true }).nullable().optional(),
    lostReason: z.enum(lostReasons).nullable().optional(),
    recontactOn: date.nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.column === "lost" && !v.lostReason) ctx.addIssue({ code: "custom", path: ["lostReason"], message: "무산 사유를 골라주세요." });
  });

// POST /engagements/{id}/move — 시즌 파이프라인에서 카드를 다른 칸으로 옮긴다(컨택 상세의 무산 처리도 이 경로).
// 칸 → 단계: 연락함·회신 대기 contacted · 미팅 예정/미팅 후 회신 대기 discussing · 확정 won · 무산 closed.
// 미팅 예정과 미팅 후 회신 대기는 앞으로의 미팅이 있느냐로 갈린다(노션 성사 여부와 같은 규칙):
//   미팅 예정으로 옮기면 미팅 일시를 받아 미팅 기록을 만들거나 옮기고, 미팅 후 회신 대기로 옮기면 남은 미팅을 지금 끝난 것으로 둔다.
// 무산은 사유·재연락 시점을 저장하고 노션 "최근 상태" 앞에 "무산(사유)"를 붙인다(노션에 사유 칸이 없다).
export const POST = withListupApiHandler<{ engagementId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const body = parseInput(input, await req.json().catch(() => null), "옮길 단계를 다시 확인해주세요.");
  const now = new Date();
  const engagement = await prisma.$transaction(async (tx) => {
    const current = await tx.engagement.findUnique({
      where: { id: params.engagementId },
      include: { ...engagementInclude, activities: { where: { type: "meeting", occurredAt: { gt: now } }, select: { id: true } } },
    });
    if (!current) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
    const future = current.activities;
    if (body.column === "meeting") {
      const at = body.meetingAt ? new Date(body.meetingAt) : null;
      if (at && at <= now) throw new ApiError("VALIDATION_ERROR", "미팅 일시는 지금 이후여야 합니다.");
      if (!at && !future.length) throw new ApiError("VALIDATION_ERROR", "미팅 일시를 적어주세요.");
      if (at && future[0]) await tx.engagementActivity.update({ where: { id: future[0].id }, data: { occurredAt: at } });
      else if (at)
        await tx.engagementActivity.create({
          data: { engagementId: current.id, type: "meeting", body: "미팅", occurredAt: at, ourAttendeeIds: [current.ownerId], authorId: member.id },
        });
    } else if (future.length) {
      // 미팅 예정이 아닌 칸으로 옮기면 남은 미팅은 이미 끝난 것으로 본다.
      await tx.engagementActivity.updateMany({ where: { id: { in: future.map((m) => m.id) } }, data: { occurredAt: now } });
    }
    const lost = body.column === "lost";
    await tx.engagement.update({
      where: { id: current.id },
      data: lost
        ? {
            lostReason: body.lostReason!,
            recontactOn: body.recontactOn ? parseDate(body.recontactOn) : null,
            latestStatus: lostStatusText(body.lostReason!, body.recontactOn ?? null, current.latestStatus),
            nextAction: body.recontactOn ? "재연락" : null,
            nextActionDueDate: body.recontactOn ? parseDate(body.recontactOn) : null,
          }
        : {
            lostReason: null,
            ...(body.nextAction !== undefined ? { nextAction: body.nextAction || null } : {}),
            ...(body.nextActionDueDate !== undefined
              ? { nextActionDueDate: body.nextActionDueDate ? parseDate(body.nextActionDueDate) : null }
              : {}),
          },
    });
    await changeEngagementStage(tx, { id: current.id, ...stageInputOf(current) }, salesColumnStage[body.column], member.id, now);
    return tx.engagement.findUniqueOrThrow({ where: { id: current.id }, include: engagementInclude });
  });
  // 무산하며 재연락 날짜를 적었으면 그날 담당자에게 알림(대협 팀 홈 업무).
  if (body.column === "lost" && body.recontactOn) await scheduleRecontact(engagement.id, body.recontactOn, member.id);
  await queueNotionPush(engagement.id);
  return { body: successBody(serializeEngagement(engagement, await memberNames(prisma, ownerIdsOf(engagement)))) };
});
