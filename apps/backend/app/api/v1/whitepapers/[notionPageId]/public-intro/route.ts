import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { addRequest, loadProjectRequests, saveIntroDraft, saveProjectRequests, type ProjectRequest } from "@/pr/projectRequests";
import { introProject, parseIntro } from "@/pr/publicIntroInput";
import { notifyProjectRequest } from "@/pr/projectRequestSlack";

// POST /api/v1/whitepapers/:notionPageId/public-intro — 공개 소개 작성·수정 요청.
// 관리자·PR팀·이 프로젝트 참여자만 올린다(canWritePublicIntro). 바로 공개되지 않고
// PR팀이 /pr 또는 Slack 알림 버튼으로 승인해야 반영된다(src/pr/projectRequests.ts).
// 올리면 그 사람의 임시저장은 지운다.
export const POST = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const project = await introProject(member, params.notionPageId);
  const record = parseIntro(await req.json().catch(() => null), project.notionPageId);

  const request: ProjectRequest = {
    id: crypto.randomUUID(),
    notionPageId: project.notionPageId,
    record,
    requestedBy: member.displayName,
    requestedById: member.id,
    requestedAt: new Date().toISOString(),
    status: "pending",
  };
  await saveProjectRequests(addRequest(await loadProjectRequests(), request), member.displayName);
  await saveIntroDraft(project.notionPageId, member.id, null, member.displayName);
  await notifyProjectRequest(request);
  return {
    status: 201,
    body: successBody(
      { requestedBy: request.requestedBy, requestedAt: request.requestedAt, mine: true, record: request.record },
      requestId,
    ),
  };
});
