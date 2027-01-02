import { withApiHandler } from "@/nut/lib/apiHandler";
import { projectThumbnails } from "@/hr/lib/whitepapers";
import { periodProjects } from "@/nut/lib/contractProjects";
import { successBody } from "@/nut/lib/errors";
import { periodFrom } from "@/nut/lib/respond";

// 이 반기 프로젝트(분기별 DH 프로젝트)와 금액(계약)·팀 지원비 연결 상태. ?period=<id>
export const GET = withApiHandler(async (req, { requestId }) => {
  const periodId = await periodFrom(req.nextUrl.searchParams.get("period"));
  // 금액을 아직 안 적은 프로젝트도 목록에서 썸네일이 보이게 한다(적은 것은 계약에 이미 실려 간다).
  const [projects, thumbnails] = await Promise.all([periodProjects(periodId), projectThumbnails().catch(() => new Map<string, string>())]);
  const data = projects.map((p) => ({ ...p, thumbnailUrl: (p.notionPageId && thumbnails.get(p.notionPageId.replace(/-/g, ""))) || null }));
  return { body: successBody(data, requestId) };
});
