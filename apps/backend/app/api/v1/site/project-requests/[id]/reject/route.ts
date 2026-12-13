import { actorName } from "@/portal/lib/actor";
import { z } from "zod";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireProjectReviewer, reviewProjectRequest } from "@/pr/projectRequests";

// 반려 사유는 선택(공개 소개는 고쳐서 다시 올리면 되므로).
const Body = z.object({ note: z.string().trim().max(1000).optional() }).catch({});

export const POST = withApiHandler<{ id: string }>(async (req, { member, params, requestId }) => {
  requireProjectReviewer(member);
  const { note } = Body.parse(await req.json().catch(() => ({})));
  const request = await reviewProjectRequest(params.id, "rejected", actorName(member), note || undefined);
  return { body: successBody(request, requestId) };
});
