import { z } from "zod";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { getViewer, listWhitepapersFor } from "@/hr/lib/whitepapers";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { canCreateProject, createProject, projectFields } from "@/dh/lib/projects";
import { prisma } from "@/lib/prisma";

// GET /api/v1/whitepapers — Projects 앱(/projects) 목록. 디렉토리처럼 전체를 한 번에
// 주고 검색·필터는 프런트가 메모리에서 한다(백서는 수십 건 규모). 항목마다 보는 사람
// 기준의 isMine(참여 여부)·canRead(본문 열람 가능)가 붙는다. canCreate는 "프로젝트 만들기" 버튼용.
// 경로가 /projects가 아닌 이유: /api/v1/projects는 dh의 프로젝트 API가 쓰고 있다.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  const whitepapers = await listWhitepapersFor(await getViewer(member));
  return { body: successBody({ whitepapers, canCreate: canCreateProject(member) }, requestId) };
});

const names = z.array(z.string().trim().min(1).max(100)).max(30);
const personIds = z.array(z.string().min(1).max(64)).max(50);

const createInput = z.object({
  company: z.union([
    z.object({ id: z.string().min(1) }).strict(),
    z.object({ name: z.string().trim().min(1).max(200), description: z.string().trim().max(1000).optional() }).strict(),
  ]),
  pageName: z.string().trim().max(200).optional(),
  title: projectFields.title, // 한줄설명
  year: projectFields.year,
  quarter: projectFields.quarter,
  side: z.boolean().optional(),
  technology: names.optional(),
  industry: names.optional(),
  pmIds: personIds.optional(),
  memberIds: personIds.optional(),
}).strict();

// POST /api/v1/whitepapers — 프로젝트 탭 "프로젝트 만들기". 대협 "협업 추가"와 같은 createProject()로
// Notion 백서 페이지(템플릿 본문 복사)와 dh.past_projects 행을 함께 만든다.
export const POST = withListupApiHandler(async (req, { member }) => {
  if (!canCreateProject(member)) throw new ApiError("FORBIDDEN", "관리자·대외협력 팀장만 프로젝트를 만들 수 있습니다.");
  const parsed = createInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "프로젝트 정보가 올바르지 않습니다.");
  const { result: project, templateCopied } = await createProject(parsed.data, member, (write) =>
    prisma.$transaction(write, { maxWait: 10_000, timeout: 15_000 }),
  );
  return { status: 201, body: { data: { notionPageId: project.notionPageId, templateCopied } } };
});
