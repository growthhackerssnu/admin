import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { engagementInclude, memberNames, ownerIdsOf, parseDate, parseInput, serializeEngagement } from "@/dh/lib/crm/engagement";
import { completedActivityType } from "@/dh/lib/crm/sales";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";

const input = z
  .object({
    nextAction: z.string().trim().max(500).nullable(),
    nextActionDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    note: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((v) => !v.nextActionDueDate || v.nextAction, "다음 할 일을 적어주세요.");

// POST /engagements/{id}/complete — 오늘 할 일의 "완료". 지금 할 일을 활동 기록(메일·통화·메모)으로 남기고
// 다음 할 일·날짜로 바꾼다. 할 일이 없던 컨택(멈춘 곳의 "다음 할 일 정하기")은 기록 없이 다음 할 일만 정한다.
// 완료 기록은 노션 "최근 상태"를 바꾸지 않는다(사람이 쓴 메모만 최근 상태가 된다).
export const POST = withListupApiHandler<{ engagementId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const body = parseInput(input, await req.json().catch(() => null), "다음 할 일을 다시 확인해주세요.");
  const engagement = await prisma.$transaction(async (tx) => {
    const current = await tx.engagement.findUnique({ where: { id: params.engagementId }, select: { id: true, nextAction: true } });
    if (!current) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
    if (current.nextAction)
      await tx.engagementActivity.create({
        data: {
          engagementId: current.id,
          type: completedActivityType(current.nextAction),
          body: `완료: ${current.nextAction}${body.note ? ` — ${body.note}` : ""}`,
          occurredAt: new Date(),
          authorId: member.id,
        },
      });
    return tx.engagement.update({
      where: { id: current.id },
      data: {
        nextAction: body.nextAction || null,
        nextActionDueDate: body.nextActionDueDate ? parseDate(body.nextActionDueDate) : null,
      },
      include: engagementInclude,
    });
  });
  await queueNotionPush(engagement.id);
  return { body: successBody(serializeEngagement(engagement, await memberNames(prisma, ownerIdsOf(engagement)))) };
});
