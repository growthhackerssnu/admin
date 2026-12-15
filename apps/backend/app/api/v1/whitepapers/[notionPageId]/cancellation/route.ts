import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { setProjectCancelled } from "@/dh/lib/projects";

const body = z.object({ cancelled: z.boolean() }).strict();

// PUT /api/v1/whitepapers/:notionPageId/cancellation — 프로젝트 무산 처리({cancelled: true})와 되돌리기(false).
// dh.past_projects.status만 바꾼다(Notion에는 상태 칸이 없다). 관리자·대외협력 팀장만.
export const PUT = withListupApiHandler<{ notionPageId: string }>(async (req, { member, params }) => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "무산 처리 요청이 올바르지 않습니다.");
  await setProjectCancelled(params.notionPageId, parsed.data.cancelled, member);
  return { body: { data: { cancelled: parsed.data.cancelled } } };
});
