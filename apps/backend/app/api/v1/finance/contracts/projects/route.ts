import { withApiHandler } from "@/nut/lib/apiHandler";
import { periodProjects } from "@/nut/lib/contractProjects";
import { successBody } from "@/nut/lib/errors";
import { periodFrom } from "@/nut/lib/respond";

// 이 반기 프로젝트(분기별 DH 프로젝트)와 금액(계약)·팀 지원비 연결 상태. ?period=<id>
export const GET = withApiHandler(async (req, { requestId }) => {
  const periodId = await periodFrom(req.nextUrl.searchParams.get("period"));
  return { body: successBody(await periodProjects(periodId), requestId) };
});
