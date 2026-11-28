import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { DraftPatchInput, deleteDraft, getDraft, parseInput, requireQuestEditor, updateDraft } from "@/hr/lib/questDrafts";
import { requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests/drafts/:id — 본문과 첨부(서명 URL 1시간). 보기는 퀘스트 보관함과 같은 사람.
export const GET = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireQuestAccess(member);
  return { body: successBody(await getDraft(params.id), requestId) };
});

// PATCH — 자동 저장·완료 표시. baseUpdatedAt이 지금 값과 다르면 409(다른 사람이 먼저 고침).
export const PATCH = withApiHandler<{ id: string }>(async (req, { member, requestId, params }) => {
  requireQuestEditor(member);
  const input = parseInput(DraftPatchInput, await req.json().catch(() => null));
  return { body: successBody(await updateDraft(member, params.id, input), requestId) };
});

export const DELETE = withApiHandler<{ id: string }>(async (_req, { member, requestId, params }) => {
  requireQuestEditor(member);
  await deleteDraft(params.id);
  return { body: successBody({ ok: true }, requestId) };
});
