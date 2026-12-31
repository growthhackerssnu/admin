import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { canEditProject } from "@/dh/lib/projects";
import { notionErrorMessage, readProjectPage } from "@/hr/lib/projectNotion";
import { getViewer, invalidateWhitepaperDetail, invalidateWhitepaperList } from "@/hr/lib/whitepapers";
import {
  BodyEditError,
  planBodyWrite,
  readBody,
  revisionOf,
  writeBody,
  type EditUnit,
} from "@/hr/lib/whitepaperBody";
import { openBody } from "@/hr/lib/whitepaperEdit";

// GET·PUT /api/v1/whitepapers/:notionPageId/body — 프로젝트 상세의 백서 본문 편집. 본문을 블록 트리(units, whitepaperBody.ts의
// EditUnit)로 주고받고 Notion 페이지 블록에 바로 쓴다. revision은 편집 시작 시점 표시(충돌 확인용 base).
// 권한은 정보 수정(PATCH)과 같다(canEditProject).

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

async function notion<T>(fn: () => Promise<T>, what: string): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, what));
  }
}

export const GET = withListupApiHandler<{ notionPageId: string }>(async (_req, { member, params }) => {
  const page = await editablePage(member, params.notionPageId);
  return { body: { data: await notion(() => openBody(page), "백서 본문을 읽") } };
});

const span = z
  .object({
    text: z.string().max(20_000),
    href: z.string().max(2000).nullable().optional(),
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
    strikethrough: z.literal(true).optional(),
    underline: z.literal(true).optional(),
    code: z.literal(true).optional(),
    color: z.string().max(40).optional(),
    mention: z.record(z.unknown()).optional(),
    equation: z.string().max(2000).optional(),
  })
  .strict();
const spans = z.array(span).max(500);
const unit: z.ZodType<EditUnit> = z.lazy(() =>
  z.union([
    z.object({ kept: z.string().max(200), id: z.string().max(64), reason: z.string().max(200) }).strict(),
    z
      .object({
        id: z.string().max(64).nullable().optional(),
        type: z.enum([
          "paragraph", "heading_1", "heading_2", "heading_3", "heading_4", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote",
          "callout", "code", "divider", "image", "table", "table_row", "column_list", "column",
        ]),
        richText: spans.optional(),
        color: z.string().max(40).optional(),
        checked: z.boolean().optional(),
        icon: z.object({ type: z.string() }).passthrough().nullable().optional(),
        toggleable: z.boolean().optional(),
        language: z.string().max(40).optional(),
        caption: spans.optional(),
        url: z.string().max(4000).optional(),
        hosted: z.boolean().optional(),
        hasColumnHeader: z.boolean().optional(),
        hasRowHeader: z.boolean().optional(),
        cells: z.array(spans).max(100).optional(),
        children: z.array(unit).max(2000).optional(),
      })
      .strict(),
  ]),
) as z.ZodType<EditUnit>;
const putInput = z.object({ base: z.string().max(100), units: z.array(unit).max(3000) }).strict();

// base는 편집을 시작할 때 받은 revision이다. 그 사이 Notion에서 바뀌었으면 덮어쓰지 않는다.
export const PUT = withListupApiHandler<{ notionPageId: string }>(async (req, { member, params }) => {
  const parsed = putInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "백서 수정 요청이 올바르지 않습니다.");
  const page = await editablePage(member, params.notionPageId);
  const read = await notion(() => readBody(page.id), "백서 본문을 읽");
  if (revisionOf(read.units) !== parsed.data.base) {
    // 다시 불러올 때 저장해 둔 낡은 본문이 또 나오지 않게 비운다.
    await invalidateWhitepaperDetail(page.id).catch((err) => console.error("[whitepapers/body] 백서 캐시 비우기 실패", err));
    throw new ApiError("REVISION_CONFLICT", "편집하는 사이 Notion에서 백서가 바뀌었습니다. 다시 불러와 고쳐 주세요.");
  }
  let ops: ReturnType<typeof planBodyWrite>;
  try {
    ops = planBodyWrite(page.id, read.units, parsed.data.units, read.colors);
  } catch (err) {
    if (err instanceof BodyEditError) throw new ApiError("VALIDATION_ERROR", err.message);
    throw err;
  }
  if (!ops.length) return { body: { data: { ok: true, changed: 0 } } };
  try {
    await writeBody(ops);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "백서를 쓰"));
  } finally {
    await Promise.all([invalidateWhitepaperDetail(page.id), invalidateWhitepaperList()]).catch((err) =>
      console.error("[whitepapers/body] 백서 캐시 비우기 실패", err),
    );
  }
  return { body: { data: { ok: true, changed: ops.length } } };
});
