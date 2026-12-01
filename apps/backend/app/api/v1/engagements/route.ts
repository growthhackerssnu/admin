import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { withIdempotency } from "@/dh/lib/idempotency";
import {
  assertExternalTeam,
  assertPeople,
  createEngagementInput,
  engagementInclude,
  memberNames,
  parseDate,
  parseInput,
  serializeEngagement,
} from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";

// POST /engagements — 인바운드·소개·재수주 등 대협봇 밖의 컨택을 직접 등록한다. 대외협력 팀원 누구나.
// 기업은 고르거나 새로 만들고, 상대 담당자는 고르거나 이름·직함·이메일·전화로 바로 추가한다.
// 메모를 적으면 첫 활동 기록으로 남는다.
export const POST = withListupApiHandler(async (req, { member }) => {
  requireExternalReader(member);
  const input = parseInput(createEngagementInput, await req.json().catch(() => null), "컨택 정보를 다시 확인해주세요.");
  const result = await withIdempotency(req, member, "POST /engagements", input, async (tx) => {
    const company =
      "id" in input.company
        ? await tx.company.findUnique({ where: { id: input.company.id }, select: { id: true } })
        : await tx.company.create({
            data: { name: input.company.name, product: input.company.description || null },
            select: { id: true },
          });
    if (!company) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");
    const counterpart = input.counterpart;
    await assertPeople(tx, company.id, {
      memberIds: [input.ownerId],
      contactIds: counterpart && "contactId" in counterpart ? [counterpart.contactId] : [],
    });
    await assertExternalTeam(tx, [input.ownerId]);
    if (input.targetQuarterId && !(await tx.targetQuarter.findUnique({ where: { id: input.targetQuarterId } })))
      throw new ApiError("VALIDATION_ERROR", "목표 분기를 다시 선택해주세요.");

    let counterpartContactId: string | null = null;
    if (counterpart && "contactId" in counterpart) counterpartContactId = counterpart.contactId;
    else if (counterpart) {
      const contact = await tx.contact.create({
        data: { companyId: company.id, name: counterpart.name, title: counterpart.title, phone: counterpart.phone },
      });
      counterpartContactId = contact.id;
      const address = counterpart.email?.toLowerCase();
      // 같은 주소가 이미 이 기업에 있으면(다른 관계자 것일 수도 있다) 새로 만들지 않는다.
      if (address && !(await tx.contactEndpoint.findFirst({ where: { companyId: company.id, channel: "email", address } })))
        await tx.contactEndpoint.create({
          data: {
            companyId: company.id,
            contactId: contact.id,
            channel: "email",
            address,
            discoveryMethod: "user_provided",
            ownershipStatus: "supported",
          },
        });
    }
    const now = new Date();
    const engagement = await tx.engagement.create({
      data: {
        companyId: company.id,
        source: input.source,
        ownerId: input.ownerId,
        counterpartContactId,
        stage: input.stage,
        stageSetAt: now,
        stageSetById: member.id,
        targetQuarterId: input.targetQuarterId ?? null,
        startedAt: parseDate(input.startedAt),
        nextAction: input.nextAction,
        nextActionDueDate: input.nextActionDueDate ? parseDate(input.nextActionDueDate) : null,
        createdById: member.id,
      },
      include: engagementInclude,
    });
    if (input.memo)
      await tx.engagementActivity.create({
        data: { engagementId: engagement.id, type: "note", body: input.memo, occurredAt: now, authorId: member.id },
      });
    return { status: 201, body: { data: serializeEngagement(engagement, await memberNames(tx, [engagement.ownerId])) } };
  });
  // 인바운드·소개 등은 노션 수주 현황에도 행을 만든다(비동기).
  await queueNotionPush(result.body.data.id);
  return result;
});
