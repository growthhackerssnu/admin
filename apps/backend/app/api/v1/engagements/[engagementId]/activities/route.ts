import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { withIdempotency } from "@/dh/lib/idempotency";
import { activityInput, assertPeople, memberNames, parseInput, serializeActivity } from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";

// POST /engagements/{id}/activities — 메모·미팅·통화·메일을 남긴다. 대외협력 팀원 누구나.
// 미팅은 시각(앞으로의 일정도 된다)·장소/링크·참석자(우리 쪽 회원, 상대 쪽 상대 담당자)를 함께 적는다.
// 메모는 컨택의 최근 상태(노션 "최근 상태")로도 남는다.
export const POST = withListupApiHandler<{ engagementId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const input = parseInput(activityInput, await req.json().catch(() => null), "활동 기록을 다시 확인해주세요.");
  const result = await withIdempotency(req, member, `POST /engagements/${params.engagementId}/activities`, input, async (tx) => {
    const engagement = await tx.engagement.findUnique({ where: { id: params.engagementId }, select: { companyId: true } });
    if (!engagement) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
    await assertPeople(tx, engagement.companyId, { memberIds: input.ourAttendeeIds, contactIds: input.theirAttendeeIds });
    const activity = await tx.engagementActivity.create({
      data: { ...input, occurredAt: new Date(input.occurredAt), engagementId: params.engagementId, authorId: member.id },
    });
    // 가장 최근 메모가 노션 "최근 상태"가 된다.
    if (input.type === "note" && input.body)
      await tx.engagement.update({ where: { id: params.engagementId }, data: { latestStatus: input.body } });
    const contacts = await tx.contact.findMany({ where: { id: { in: input.theirAttendeeIds } }, select: { id: true, name: true } });
    const names = await memberNames(tx, [member.id, ...input.ourAttendeeIds]);
    return { status: 201, body: { data: serializeActivity(activity, names, new Map(contacts.map((c) => [c.id, c.name]))) } };
  });
  // 미팅이 잡히면 노션 수주 현황에도 쓴다(비동기).
  await queueNotionPush(params.engagementId);
  return result;
});
