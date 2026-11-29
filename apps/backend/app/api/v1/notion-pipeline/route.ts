import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { ApiError } from "@/dh/lib/errors";
import { pipelineStatus, syncFromNotion } from "@/dh/lib/crm/notionPipeline";
import { prisma } from "@/lib/prisma";

// GET /notion-pipeline — 노션 "프로젝트 수주 현황" DB 연결 상태. 대협 설정에 보인다.
export const GET = withListupApiHandler(async (req, { member }) => {
  requireExternalReader(member);
  return { body: successBody(await pipelineStatus(req.nextUrl.searchParams.get("fresh") === "1")) };
});

// POST /notion-pipeline — "노션에서 가져오기". 10분마다 도는 동기화를 지금 한 번 돌린다. 팀장·관리자만.
export const POST = withListupApiHandler(async (_req, { member }) => {
  requireExternalLead(member);
  const status = await pipelineStatus(true);
  if (!status.connected) throw new ApiError("STATE_CONFLICT", status.message);
  const s = await syncFromNotion(prisma, { apply: true, actorId: member.id });
  return {
    body: successBody({
      rows: s.rows,
      companiesCreated: s.companiesCreated.length,
      engagementsCreated: s.engagementsCreated.length,
      engagementsLinked: s.engagementsLinked.length,
      engagementsUpdated: s.engagementsUpdated.length,
      meetings: s.meetings.created.length + s.meetings.moved.length,
      skipped: s.skipped,
      errors: s.errors,
    }),
  };
});
