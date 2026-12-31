import { withApiHandler } from "@/hr/lib/apiHandler";
import { requireReviewer } from "@/hr/lib/auth";
import { ApiError, successBody } from "@/hr/lib/errors";
import { signIntroImages, unsignIntroImages } from "@/pr/introImages";
import { editRequest, loadProjectRequests, saveProjectRequests } from "@/pr/projectRequests";
import { parseIntro } from "@/pr/publicIntroInput";

// PUT /api/v1/site/project-requests/:id — 대기 중인 공개 소개 요청의 내용을 PR팀이 고친다(관리자·PR 팀장·팀원).
// 공개는 되지 않는다. 승인은 그대로 관리자·PR 팀장만(./approve).
export const PUT = withApiHandler<{ id: string }>(async (req, { member, params, requestId }) => {
  requireReviewer(member);
  const body = await req.json().catch(() => null);
  const gone = () => new ApiError("NOT_FOUND", "대기 중인 요청이 아닙니다. 새로고침해 주세요.");
  const target = (await loadProjectRequests()).find((r) => r.id === params.id);
  if (!target) throw gone();
  const record = await unsignIntroImages(parseIntro(body, target.notionPageId), target.notionPageId);
  const done = editRequest(await loadProjectRequests(), params.id, {
    record,
    editedBy: member.displayName,
    editedAt: new Date().toISOString(),
  });
  if (!done) throw gone();
  await saveProjectRequests(done.list, member.displayName);
  return { body: successBody({ ...done.request, record: await signIntroImages(record) }, requestId) };
});
