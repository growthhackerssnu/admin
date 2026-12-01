import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  activityInput,
  assertCanEditActivity,
  assertPeople,
  memberNames,
  parseInput,
  serializeActivity,
} from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { queueNotionPush } from "@/dh/lib/crm/notionPipeline";

async function editable(member: Parameters<typeof assertCanEditActivity>[0], activityId: string) {
  const activity = await prisma.engagementActivity.findUnique({
    where: { id: activityId },
    include: { engagement: { select: { companyId: true } } },
  });
  if (!activity) throw new ApiError("NOT_FOUND", "활동 기록을 찾을 수 없습니다.");
  assertCanEditActivity(member, activity);
  return activity;
}

// PATCH /engagement-activities/{id} — 작성자나 관리자가 활동 기록을 고친다. 전체 값을 다시 보낸다.
export const PATCH = withListupApiHandler<{ activityId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const input = parseInput(activityInput, await req.json().catch(() => null), "활동 기록을 다시 확인해주세요.");
  const current = await editable(member, params.activityId);
  await assertPeople(prisma, current.engagement.companyId, { memberIds: input.ourAttendeeIds, contactIds: input.theirAttendeeIds });
  const activity = await prisma.engagementActivity.update({
    where: { id: current.id },
    data: { ...input, occurredAt: new Date(input.occurredAt) },
  });
  const contacts = await prisma.contact.findMany({ where: { id: { in: input.theirAttendeeIds } }, select: { id: true, name: true } });
  const names = await memberNames(prisma, [activity.authorId, ...input.ourAttendeeIds]);
  if (activity.type === "meeting" || current.type === "meeting") await queueNotionPush(activity.engagementId);
  return { body: successBody(serializeActivity(activity, names, new Map(contacts.map((c) => [c.id, c.name])))) };
});

// DELETE /engagement-activities/{id} — 작성자나 관리자가 지운다. 단계 변경 기록은 지울 수 없다.
export const DELETE = withListupApiHandler<{ activityId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  const current = await editable(member, params.activityId);
  await prisma.engagementActivity.delete({ where: { id: current.id } });
  if (current.type === "meeting") await queueNotionPush(current.engagementId);
  return { body: successBody({ id: current.id }) };
});
