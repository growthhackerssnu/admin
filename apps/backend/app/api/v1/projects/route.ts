import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { readIdempotentResult, withIdempotency } from "@/dh/lib/idempotency";
import { createProject, httpUrl, projectFields, serializeProject } from "@/dh/lib/projects";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

const createInput = z.object({
  company: z.union([
    z.object({ id: z.string().min(1) }).strict(),
    z.object({ name: z.string().trim().min(1).max(200), description: z.string().trim().max(1000).optional() }).strict(),
  ]),
  title: projectFields.title,
  year: projectFields.year,
  quarter: projectFields.quarter,
  status: projectFields.status,
  summary: projectFields.summary.optional(),
  ownerId: projectFields.ownerId.optional(),
  contactId: projectFields.contactId.optional(),
  resultUrl: projectFields.resultUrl.optional(),
  sourceOutreachId: z.string().min(1).optional(),
  expectedSourceOutreachVersion: z.number().int().positive().optional(),
}).strict();

// GET /projects?notionPageId= — Projects 앱 백서(Notion Projects DB 행)에 이어진 대협 기업과
// 그 기업의 마지막 연락. 가져온 프로젝트 행의 notionPageId로만 잇고 이름으로 추측하지 않는다.
// 이어진 행이 없으면 data는 null이다.
export const GET = withListupApiHandler(async (req, { member }) => {
  requireExternalReader(member);
  const notionPageId = new URL(req.url).searchParams.get("notionPageId")?.trim();
  if (!notionPageId) throw new ApiError("VALIDATION_ERROR", "notionPageId가 필요합니다.");
  const project = await prisma.pastProject.findUnique({
    where: { notionPageId },
    select: { company: { select: { id: true, name: true, _count: { select: { pastProjects: true } } } } },
  });
  if (!project) return { body: { data: null } };
  const { company } = project;
  const last = await prisma.sentMessage.findFirst({
    where: { outreach: { companyId: company.id } },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    select: { sentAt: true, outreach: { select: { outcomeStatus: true, owner: { select: { displayName: true } } } } },
  });
  return {
    body: {
      data: {
        company: { id: company.id, name: company.name },
        projectCount: company._count.pastProjects,
        lastContact: last
          ? {
              sentAt: last.sentAt.toISOString(),
              outcomeStatus: last.outreach.outcomeStatus,
              ownerName: last.outreach.owner.displayName,
            }
          : null,
      },
    },
  };
});

// 팀장·관리자가 프로젝트를 직접 등록한다(대협 "협업 추가"). 발송·수주 기록이 없는 과거 프로젝트도
// 등록할 수 있고, 수주 완료 기록이 있다고 완료 프로젝트를 자동으로 만들지는 않는다.
// 실제 생성은 프로젝트 탭과 같은 createProject() 하나로 한다 — Notion 백서 페이지와 past_projects
// 행이 함께 생긴다(dh/lib/projects.ts).
export const POST = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const parsed = createInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !httpUrl(parsed.data.resultUrl))
    throw new ApiError("VALIDATION_ERROR", "프로젝트 정보가 올바르지 않습니다.");
  const input = parsed.data;
  if (input.sourceOutreachId && !input.expectedSourceOutreachVersion)
    throw new ApiError("VALIDATION_ERROR", "수주 출처를 쓰려면 expectedSourceOutreachVersion이 필요합니다.", {
      fieldErrors: { expectedSourceOutreachVersion: "필수" },
    });
  // 같은 키 재시도는 Notion 페이지를 또 만들기 전에 이전 응답으로 돌려준다.
  const replay = await readIdempotentResult(req, member, "POST /projects", input);
  if (replay) return replay;
  const { result } = await createProject(input, member, (write) =>
    withIdempotency(req, member, "POST /projects", input, async (tx) => ({
      status: 201,
      body: { data: serializeProject(await write(tx)) },
    })),
  );
  return result;
});
