import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { normalizeId, publicProjectSchema } from "@/hr/lib/publicProjects";
import { getViewer, listWhitepapersFor } from "@/hr/lib/whitepapers";
import { addRequest, canWritePublicIntro, loadProjectRequests, saveProjectRequests, type ProjectRequest } from "@/pr/projectRequests";

// POST /api/v1/whitepapers/:notionPageId/public-intro — 공개 소개 작성·수정 요청.
// 관리자·PR팀·이 프로젝트 참여자만 올린다(canWritePublicIntro). 바로 공개되지 않고
// PR팀이 /pr에서 승인해야 반영된다(src/pr/projectRequests.ts).
export const POST = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const project = (await listWhitepapersFor(await getViewer(member))).find(
    (w) => normalizeId(w.notionPageId) === normalizeId(params.notionPageId),
  );
  if (!project) throw new ApiError("NOT_FOUND", "해당 백서를 찾을 수 없습니다.");
  if (!canWritePublicIntro(member, project.isMine))
    throw new ApiError("FORBIDDEN", "관리자, PR팀, 이 프로젝트 참여자만 공개 소개를 쓸 수 있습니다.");

  const parsed = publicProjectSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  const record = parsed.data;
  if (normalizeId(record.notionPageId) !== normalizeId(project.notionPageId))
    throw new ApiError("VALIDATION_ERROR", "다른 프로젝트의 소개는 올릴 수 없습니다.");
  if (JSON.stringify(record).length > 200_000) throw new ApiError("VALIDATION_ERROR", "내용이 너무 깁니다.");

  const request: ProjectRequest = {
    id: crypto.randomUUID(),
    notionPageId: project.notionPageId,
    record: { ...record, notionPageId: project.notionPageId },
    requestedBy: member.displayName,
    requestedById: member.id,
    requestedAt: new Date().toISOString(),
    status: "pending",
  };
  await saveProjectRequests(addRequest(await loadProjectRequests(), request), member.displayName);
  return {
    status: 201,
    body: successBody(
      { requestedBy: request.requestedBy, requestedAt: request.requestedAt, mine: true, record: request.record },
      requestId,
    ),
  };
});
