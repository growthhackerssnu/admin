import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { addRequest, loadProjectRequests, saveIntroDraft, saveProjectRequests, type ProjectRequest } from "@/pr/projectRequests";
import { getViewer } from "@/hr/lib/whitepapers";
import { introProject, isPmOf, parseIntro, publicRequestView } from "@/pr/publicIntroInput";
import { notifyProjectPms, notifyProjectRequest } from "@/pr/projectRequestSlack";
import { unsignIntroImages } from "@/pr/introImages";

// POST /api/v1/whitepapers/:notionPageId/public-intro — 공개 소개 작성·수정 요청.
// 관리자·PR팀·이 프로젝트 참여자만 올린다(canWritePublicIntro). 바로 공개되지 않고
// PR팀이 /pr 또는 Slack 알림 버튼으로 승인해야 반영된다(src/pr/projectRequests.ts).
// 올리면 그 사람의 임시저장은 지우고, PR팀 채널과 이 프로젝트 PM들(DM)에게 Slack으로 알린다.
export const POST = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const project = await introProject(member, params.notionPageId);
  // 참여자가 올린 이미지는 승인 전까지 비공개 임시 버킷에 있다 — 요청에는 참조로 적는다(introImages.ts).
  const record = await unsignIntroImages(parseIntro(await req.json().catch(() => null), project.notionPageId), project.notionPageId);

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
  await Promise.all([notifyProjectRequest(request), notifyProjectPms(request, project.members)]);
  return {
    status: 201,
    body: successBody(await publicRequestView(request, member, isPmOf(project, await getViewer(member))), requestId),
  };
});
