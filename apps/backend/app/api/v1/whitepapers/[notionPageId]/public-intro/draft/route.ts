import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { saveIntroDraft } from "@/pr/projectRequests";
import { introProject, parseIntro } from "@/pr/publicIntroInput";
import { signIntroImages, unsignIntroImages } from "@/pr/introImages";

// PUT /api/v1/whitepapers/:notionPageId/public-intro/draft — 쓰던 공개 소개 임시저장(나만 보인다).
// 양식 검사(publicProjectProblems)는 요청할 때만 한다 — 쓰다 만 내용도 저장된다.
export const PUT = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const project = await introProject(member, params.notionPageId);
  // 화면은 임시 이미지를 서명 주소로 들고 있다 — 저장은 참조로(introImages.ts).
  const record = await unsignIntroImages(parseIntro(await req.json().catch(() => null), project.notionPageId), project.notionPageId);
  const draft = await saveIntroDraft(project.notionPageId, member.id, record, member.displayName);
  return { body: successBody(draft && { ...draft, record: await signIntroImages(draft.record) }, requestId) };
});

// DELETE — 임시저장 버리기.
export const DELETE = withApiHandler<{ notionPageId: string }>(async (_req, { member, params, requestId }) => {
  const project = await introProject(member, params.notionPageId);
  await saveIntroDraft(project.notionPageId, member.id, null, member.displayName);
  return { body: successBody({ ok: true }, requestId) };
});
