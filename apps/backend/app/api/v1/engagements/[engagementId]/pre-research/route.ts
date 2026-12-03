import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { runPreResearch } from "@/dh/lib/crm/preResearch";

// POST /engagements/{id}/pre-research — 사전조사봇을 지금 돌린다(20~40초). 결과는 컨택과 노션 행 본문에 남는다.
export const POST = withListupApiHandler<{ engagementId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  const result = await runPreResearch(params.engagementId);
  return { body: { data: result } };
});
