import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  assertExternalTeam,
  assertPeople,
  changeEngagementStage,
  engagementInclude,
  memberNames,
  ownerIdsOf,
  parseDate,
  parseInput,
  serializeEngagement,
  stageInputOf,
  updateEngagementInput,
  createCounterpartContact,
  externalLeadId,
} from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";

// PATCH /engagements/{id} — 단계·담당자·상대 담당자·분기·다음 할 일을 고친다. 대외협력 팀원 누구나.
// 단계를 바꾸면 활동 기록에 단계 변경이 자동으로 남는다. 마지막에 저장한 값이 남는다(버전 검사 없음, 보드와 같다).
// 대협봇 컨택의 출처는 바꿀 수 없다(발송 기록과 이어져 있다). 우선순위는 노션 수주 현황의 우선순위와 같은 값이다.
export const PATCH = withListupApiHandler<{ engagementId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const input = parseInput(updateEngagementInput, await req.json().catch(() => null), "컨택 정보를 다시 확인해주세요.");
  const engagement = await prisma.$transaction(async (tx) => {
    const current = await tx.engagement.findUnique({ where: { id: params.engagementId }, include: engagementInclude });
    if (!current) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
    if (input.source && current.source === "outbound_bot")
      throw new ApiError("STATE_CONFLICT", "대협봇 컨택의 출처는 바꿀 수 없습니다.");
    if (input.ownerIds) input.ownerId = input.ownerIds[0];
    const nextOwners = input.ownerIds ? [...new Set(input.ownerIds)] : null;
    await assertPeople(tx, current.companyId, {
      memberIds: [...(nextOwners ?? []), input.ownerId, input.researcherId].filter((v): v is string => Boolean(v)),
      contactIds: input.counterpartContactId ? [input.counterpartContactId] : [],
    });
    // 담당자·사전조사 담당자를 바꿀 때만 지금 대외협력 팀원인지 본다(이미 정해진 예전 팀원은 그대로 둘 수 있다).
    await assertExternalTeam(tx, [
      ...(nextOwners ?? (input.ownerId ? [input.ownerId] : [])).filter((id) => !ownerIdsOf(current).includes(id)),
      ...(input.researcherId && input.researcherId !== current.researcherId ? [input.researcherId] : []),
    ]);
    if (input.targetQuarterId && !(await tx.targetQuarter.findUnique({ where: { id: input.targetQuarterId } })))
      throw new ApiError("VALIDATION_ERROR", "목표 분기를 다시 선택해주세요.");
    if (input.newCounterpart)
      input.counterpartContactId = (await createCounterpartContact(tx, current.companyId, input.newCounterpart)).id;
    // 이전 시즌 컨택을 다른 시즌으로 넘기면(이어서 수주) 대외협력팀장의 몫이 된다. 담당자를 함께 정했으면 그 값.
    if (!input.ownerId && input.targetQuarterId && current.targetQuarterId && input.targetQuarterId !== current.targetQuarterId) {
      const lead = await externalLeadId(tx);
      if (lead) input.ownerId = lead;
    }
    await tx.engagement.update({
      where: { id: current.id },
      data: {
        ...(input.source ? { source: input.source } : {}),
        ...(nextOwners
          ? { ownerId: nextOwners[0], coOwnerIds: nextOwners.slice(1) }
          : input.ownerId
            ? { ownerId: input.ownerId, coOwnerIds: current.coOwnerIds.filter((id) => id !== input.ownerId) }
            : {}),
        ...(input.counterpartContactId !== undefined ? { counterpartContactId: input.counterpartContactId } : {}),
        ...(input.targetQuarterId !== undefined ? { targetQuarterId: input.targetQuarterId } : {}),
        ...(input.startedAt ? { startedAt: parseDate(input.startedAt) } : {}),
        ...(input.nextAction !== undefined ? { nextAction: input.nextAction || null } : {}),
        ...(input.nextActionDueDate !== undefined
          ? { nextActionDueDate: input.nextActionDueDate ? parseDate(input.nextActionDueDate) : null }
          : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.researcherId !== undefined ? { researcherId: input.researcherId } : {}),
        ...(input.lostReason !== undefined ? { lostReason: input.lostReason } : {}),
        ...(input.recontactOn !== undefined ? { recontactOn: input.recontactOn ? parseDate(input.recontactOn) : null } : {}),
        ...(input.contractSignedAt !== undefined
          ? { contractSignedAt: input.contractSignedAt ? parseDate(input.contractSignedAt) : null }
          : {}),
      },
    });
    if (input.stage) await changeEngagementStage(tx, { id: current.id, ...stageInputOf(current) }, input.stage, member.id);
    return tx.engagement.findUniqueOrThrow({ where: { id: current.id }, include: engagementInclude });
  });
  // 저장한 뒤 노션 수주 현황에 맞춘다(비동기, 실패는 컨택의 "노션 동기화 실패"로 보인다).
  await queueNotionPush(engagement.id);
  return { body: successBody(serializeEngagement(engagement, await memberNames(prisma, ownerIdsOf(engagement)))) };
});

// DELETE /engagements/{id} — 잘못 만든 컨택 지우기(재컨택 버튼을 실수로 누른 경우 등). 대외협력 팀원 누구나.
// 아무 기록도 없을 때만: 활동(단계 자동 기록 말고), 노션 수주 현황 행, 대협봇 발송이 있으면 지우지 않고 무산 처리로 보낸다.
export const DELETE = withListupApiHandler<{ engagementId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  await prisma.$transaction(async (tx) => {
    const current = await tx.engagement.findUnique({ where: { id: params.engagementId }, select: { notionPageId: true, source: true } });
    if (!current) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
    const logged = await tx.engagementActivity.count({ where: { engagementId: params.engagementId, type: { not: "stage_change" } } });
    if (current.notionPageId || current.source === "outbound_bot" || logged)
      throw new ApiError("STATE_CONFLICT", "기록이 있는 컨택은 지울 수 없어요. 무산 처리하세요.");
    await tx.engagementActivity.deleteMany({ where: { engagementId: params.engagementId } });
    await tx.engagement.delete({ where: { id: params.engagementId } });
  });
  return { body: successBody({ deleted: true }) };
});
