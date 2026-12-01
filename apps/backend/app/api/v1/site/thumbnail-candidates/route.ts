import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { thumbnailCandidates } from "@/pr/siteImages";

// GET /api/v1/site/thumbnail-candidates — 공개 소개 썸네일로 다시 쓸 수 있는 이미지 전부(로그인한 회원).
// 프로젝트 앱의 공개 소개 요청 창도 같은 양식을 쓴다. 썸네일은 이미 프로젝트 목록에 보이는 것들이다.
export const GET = withApiHandler(async (_req, { requestId }) => ({
  body: successBody({ candidates: await thumbnailCandidates() }, requestId),
}));
