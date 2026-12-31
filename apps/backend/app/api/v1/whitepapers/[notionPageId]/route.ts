import { z } from "zod";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getViewer, getWhitepaperFor } from "@/hr/lib/whitepapers";
import { canWritePublicIntro, getIntroDraft, loadProjectRequests, pendingFor } from "@/pr/projectRequests";
import { signIntroImages } from "@/pr/introImages";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError as DhApiError } from "@/dh/lib/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { cancelledProjectPages, canCancelProject, canEditProject, projectFields, updateProject } from "@/dh/lib/projects";

// GET /api/v1/whitepapers/:notionPageId — 백서 상세. 본문(blocks)은 canRead일 때만
// 들어있다(alumni는 본인이 참여한 프로젝트만, whitepapers.ts 머리말 참고).
// canRead면 공개 소개 수정 요청이 PR팀 승인 대기 중인지(publicRequest)도 알려준다. 요청 내용은 올린 사람에게만.
// canEdit: PM·참여인원·한줄설명·분류·분기·백서 본문을 여기서 고칠 수 있는지(PATCH와 같은 판단).
// canWriteIntro: 공개 소개를 쓰고 요청할 수 있는지(public-intro POST와 같은 판단).
// publicDraft: 내가 임시저장해 둔 공개 소개(canWriteIntro일 때만).
export const GET = withApiHandler<{ notionPageId: string }>(async (_req, { member, params, requestId }) => {
  const viewer = await getViewer(member);
  const whitepaper = await getWhitepaperFor(viewer, params.notionPageId);
  if (!whitepaper) throw new ApiError("NOT_FOUND", "해당 백서를 찾을 수 없습니다.");
  const canEdit = canEditProject(member, viewer.notionPageId, {
    pmIds: whitepaper.members.filter((m) => m.isPm).map((m) => m.notionPageId),
    memberIds: whitepaper.members.map((m) => m.notionPageId),
  });
  const canWriteIntro = canWritePublicIntro(member, whitepaper.isMine);
  // 무산 여부와 무산 처리 권한(관리자, 운영 기수의 대외협력 팀장·회장).
  const cancelled = (await cancelledProjectPages()).has(whitepaper.notionPageId.replace(/-/g, ""));
  const status = { cancelled, canCancel: canCancelProject(member) };
  if (!whitepaper.canRead) return { body: successBody({ ...whitepaper, ...status, publicRequest: null, publicDraft: null, canEdit, canWriteIntro }, requestId) };
  const pending = pendingFor(await loadProjectRequests(), whitepaper.notionPageId);
  const mine = pending?.requestedById === member.id;
  const publicRequest = pending
    ? { requestedBy: pending.requestedBy, requestedAt: pending.requestedAt, mine, record: mine ? await signIntroImages(pending.record) : undefined }
    : null;
  // 승인 전 임시 이미지는 비공개라 잠깐 쓰는 서명 주소로 바꿔 보낸다(introImages.ts).
  const draft = canWriteIntro ? await getIntroDraft(whitepaper.notionPageId, member.id) : null;
  const publicDraft = draft && { ...draft, record: await signIntroImages(draft.record) };
  return { body: successBody({ ...whitepaper, ...status, publicRequest, publicDraft, canEdit, canWriteIntro }, requestId) };
});

const personIds = z.array(z.string().min(1).max(64)).max(50);

const patchInput = z.object({
  pmIds: personIds.optional(),
  memberIds: personIds.optional(),
  oneLiner: projectFields.title.optional(),
  technology: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  industry: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  year: projectFields.year.optional(),
  quarter: projectFields.quarter.optional(),
  side: z.boolean().optional(),
  companyId: z.string().min(1).max(64).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, "수정할 필드가 없습니다.");

// PATCH /api/v1/whitepapers/:notionPageId — 상세에서 PM·참여인원 연결과 한줄설명·기술분류·분기 수정.
// Notion 페이지에 바로 쓰고(역반영), 이어진 dh.past_projects 행과 백서 캐시를 맞춘다.
export const PATCH = withListupApiHandler<{ notionPageId: string }>(async (req, { member, params }) => {
  const parsed = patchInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new DhApiError("VALIDATION_ERROR", "프로젝트 수정 요청이 올바르지 않습니다.");
  if (parsed.data.companyId) requireExternalReader(member); // 기업 목록은 대협 권한이 있어야 본다
  const viewer = await getViewer(member);
  await updateProject(params.notionPageId, parsed.data, member, viewer.notionPageId);
  return { body: { data: { ok: true } } };
});
