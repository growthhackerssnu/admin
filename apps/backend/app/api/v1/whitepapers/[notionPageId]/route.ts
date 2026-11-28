import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getViewer, getWhitepaperFor } from "@/hr/lib/whitepapers";
import { loadProjectRequests, pendingFor } from "@/pr/projectRequests";

// GET /api/v1/whitepapers/:notionPageId — 백서 상세. 본문(blocks)은 canRead일 때만
// 들어있다(alumni는 본인이 참여한 프로젝트만, whitepapers.ts 머리말 참고).
// canRead면 공개 소개 수정 요청이 PR팀 승인 대기 중인지(publicRequest)도 알려준다. 요청 내용은 올린 사람에게만.
export const GET = withApiHandler<{ notionPageId: string }>(async (_req, { member, params, requestId }) => {
  const whitepaper = await getWhitepaperFor(await getViewer(member), params.notionPageId);
  if (!whitepaper) throw new ApiError("NOT_FOUND", "해당 백서를 찾을 수 없습니다.");
  if (!whitepaper.canRead) return { body: successBody({ ...whitepaper, publicRequest: null }, requestId) };
  const pending = pendingFor(await loadProjectRequests(), whitepaper.notionPageId);
  const mine = pending?.requestedById === member.id;
  const publicRequest = pending
    ? { requestedBy: pending.requestedBy, requestedAt: pending.requestedAt, mine, record: mine ? pending.record : undefined }
    : null;
  return { body: successBody({ ...whitepaper, publicRequest }, requestId) };
});
