import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { addProjectContracts, periodProjects } from "@/nut/lib/contractProjects";
import { successBody } from "@/nut/lib/errors";
import { overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 이 반기 프로젝트(분기별 DH 프로젝트)와 계약 연결 상태. ?period=<id>
export const GET = withApiHandler(async (req, { requestId }) => {
  const periodId = await periodFrom(req.nextUrl.searchParams.get("period"));
  return { body: successBody(await periodProjects(periodId), requestId) };
});

// 고른 프로젝트들을 계약으로 만든다(공급가액 0, 이미 계약 있는 프로젝트는 건너뛴다). 쓰기는 총무·admin.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({ periodId: z.string().optional(), projectIds: z.array(z.string()).min(1).max(100) }),
  );
  const periodId = await periodFrom(body.periodId);
  await addProjectContracts(periodId, body.projectIds);
  return { body: await overviewBody(periodId, member, requestId), status: 201 };
});
