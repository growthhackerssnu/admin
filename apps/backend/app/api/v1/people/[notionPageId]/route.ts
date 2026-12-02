import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getPersonDetail } from "@/hr/lib/peopleCache";
import { getProjectTextLinks, projectThumbnails } from "@/hr/lib/whitepapers";

// GET /api/v1/people/:notionPageId — 프로필 상세 화면(/hr/people/:id) 조회
// 모드가 쓴다(ARCHITECTURE.md §12.3). 본인 여부·수정 가능 여부 판단은
// 프런트가 이 응답의 notionPageId를 GET /api/v1/people/me의 notionPageId와 비교해서
// 하고, 여기선 권한 체크를 하지 않는다 — 로그인한 사람이면 누구나 서로의
// 프로필을 볼 수 있는 디렉토리이기 때문(PRD §6.2).
export const GET = withApiHandler<{ notionPageId: string }>(async (_req, { params, requestId }) => {
  const person = await getPersonDetail(params.notionPageId);
  if (!person) throw new ApiError("NOT_FOUND", "해당 알럼나이를 찾을 수 없습니다.");
  // Projects 자유 텍스트 줄마다 이어질 백서 ID(줄 순서 그대로, 없으면 null).
  // 프로필 캐시와 따로 두고 응답할 때 백서 목록과 맞춘다.
  // projectsTextThumbs: 같은 줄 프로젝트의 기업 로고(썸네일) — 화면이 링크 앞에 작게 붙인다(노션 링크 멘션처럼).
  const [projectsTextLinks, thumbs] = await Promise.all([
    getProjectTextLinks(person.notionPageId, person.projectsText),
    projectThumbnails(),
  ]);
  const projectsTextThumbs = projectsTextLinks.map((id) => (id ? (thumbs.get(id.replace(/-/g, "")) ?? null) : null));
  return { body: successBody({ ...person, projectsTextLinks, projectsTextThumbs }, requestId) };
});
