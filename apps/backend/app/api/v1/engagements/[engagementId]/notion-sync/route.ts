import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { ApiError } from "@/dh/lib/errors";
import { engagementInclude, memberNames, ownerIdsOf, serializeEngagement } from "@/dh/lib/crm/engagement";
import { pipelineErrorMessage, pushEngagement } from "@/dh/lib/crm/notionPipeline";
import { prisma } from "@/lib/prisma";

// POST /engagements/{id}/notion-sync — "노션 동기화 실패 · 다시 시도". 큐를 거치지 않고 바로 노션에 맞춘다.
export const POST = withListupApiHandler<{ engagementId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  try {
    await pushEngagement(prisma, params.engagementId);
  } catch (err) {
    throw new ApiError("STATE_CONFLICT", pipelineErrorMessage(err));
  }
  const engagement = await prisma.engagement.findUnique({ where: { id: params.engagementId }, include: engagementInclude });
  if (!engagement) throw new ApiError("NOT_FOUND", "컨택을 찾을 수 없습니다.");
  return { body: successBody(serializeEngagement(engagement, await memberNames(prisma, ownerIdsOf(engagement)))) };
});
