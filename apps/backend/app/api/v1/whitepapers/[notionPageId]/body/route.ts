import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { canEditProject } from "@/dh/lib/projects";
import { notionErrorMessage, readProjectPage } from "@/hr/lib/projectNotion";
import { getViewer, invalidateWhitepaperDetail, invalidateWhitepaperList } from "@/hr/lib/whitepapers";
import { BodyEditError, planBodyWrite, readBody, sourceText, writeBody } from "@/hr/lib/whitepaperBody";

// GET·PUT /api/v1/whitepapers/:notionPageId/body — 프로젝트 상세의 "백서 편집". 본문을 줄 글(whitepaperBody.ts)로
// 주고받고 Notion 페이지 블록에 바로 쓴다. 권한은 정보 수정(PATCH)과 같다(canEditProject).

async function editablePage(member: MemberWithOpsRoles, notionPageId: string) {
  let page: Awaited<ReturnType<typeof readProjectPage>>;
  try {
    page = await readProjectPage(notionPageId);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "프로젝트를 읽"));
  }
  if (!page) throw new ApiError("NOT_FOUND", "프로젝트를 찾지 못했습니다.");
  const viewer = await getViewer(member);
  if (!canEditProject(member, viewer.notionPageId, page))
    throw new ApiError("FORBIDDEN", "이 프로젝트의 PM·참여인원(운영진), 대외협력 팀장, 관리자만 백서를 고칠 수 있습니다.");
  return page;
}

async function readSource(pageId: string) {
  try {
    return await readBody(pageId);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "백서 본문을 읽"));
  }
}

export const GET = withListupApiHandler<{ notionPageId: string }>(async (_req, { member, params }) => {
  const page = await editablePage(member, params.notionPageId);
  const { units } = await readSource(page.id);
  return { body: { data: { source: sourceText(units), keptCount: units.filter((u) => u.kept).length } } };
});

const putInput = z.object({ base: z.string().max(200_000), source: z.string().max(200_000) }).strict();
const normalize = (s: string) => s.replace(/\r\n?/g, "\n");

// base는 편집을 시작할 때 받은 source다. 그 사이 Notion에서 바뀌었으면 덮어쓰지 않는다.
export const PUT = withListupApiHandler<{ notionPageId: string }>(async (req, { member, params }) => {
  const parsed = putInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "백서 수정 요청이 올바르지 않습니다.");
  const page = await editablePage(member, params.notionPageId);
  const { units, colors } = await readSource(page.id);
  if (sourceText(units) !== normalize(parsed.data.base))
    throw new ApiError("REVISION_CONFLICT", "편집하는 사이 Notion에서 백서가 바뀌었습니다. 다시 불러와 고쳐 주세요.");
  let plan: ReturnType<typeof planBodyWrite>;
  try {
    plan = planBodyWrite(units, normalize(parsed.data.source), colors);
  } catch (err) {
    if (err instanceof BodyEditError) throw new ApiError("VALIDATION_ERROR", err.message);
    throw err;
  }
  try {
    await writeBody(page.id, plan);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "백서를 쓰"));
  } finally {
    await Promise.all([invalidateWhitepaperDetail(page.id), invalidateWhitepaperList()]).catch((err) =>
      console.error("[whitepapers/body] 백서 캐시 비우기 실패", err),
    );
  }
  return { body: { data: { ok: true } } };
});
