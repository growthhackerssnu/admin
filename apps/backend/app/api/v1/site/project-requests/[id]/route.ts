import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { signIntroImages, unsignIntroImages } from "@/pr/introImages";
import { canEditProjectRequest, editRequest, loadProjectRequests, requireSeenVersion, saveProjectRequests } from "@/pr/projectRequests";
import { isProjectPm, parseIntro } from "@/pr/publicIntroInput";

// PUT /api/v1/site/project-requests/:id?version= — 대기 중인 공개 소개 요청의 내용을 고친다(관리자·PR팀·그 프로젝트 PM).
// 공개는 되지 않는다. 승인은 그대로 관리자·PR 팀장만(./approve). version은 화면이 본 내용의 버전으로, 그 뒤에 누가 고쳤으면 막는다.
export const PUT = withApiHandler<{ id: string }>(async (req, { member, params, requestId }) => {
  const body = await req.json().catch(() => null);
  const seen = req.nextUrl.searchParams.get("version");
  const gone = () => new ApiError("NOT_FOUND", "대기 중인 요청이 아닙니다. 새로고침해 주세요.");
  const target = (await loadProjectRequests()).find((r) => r.id === params.id);
  if (!target) throw gone();
  if (!canEditProjectRequest(member, false) && !(await isProjectPm(member, target.notionPageId)))
    throw new ApiError("FORBIDDEN", "관리자, PR팀, 이 프로젝트의 PM만 요청을 고칠 수 있습니다.");
  const record = await unsignIntroImages(parseIntro(body, target.notionPageId), target.notionPageId);
  const list = await loadProjectRequests();
  requireSeenVersion(list.find((r) => r.id === params.id), seen);
  const done = editRequest(list, params.id, { record, editedBy: member.displayName, editedAt: new Date().toISOString() });
  if (!done) throw gone();
  await saveProjectRequests(done.list, member.displayName);
  return { body: successBody({ ...done.request, record: await signIntroImages(record) }, requestId) };
});
