import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { todaysBirthdays } from "@/hr/lib/birthdays";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";

// GET /api/v1/birthdays — 오늘(한국 시간) 생일인 acting 회원 [{ notionPageId, name, photo }].
// 사진에 파티 모자를 씌우고, 생일 테마(그날 모두에게 켜진다)가 이름·사진을 띄운다.
export const GET = withApiHandler(async (_req, { requestId }) => {
  const [people, photo] = await Promise.all([todaysBirthdays(), loadPhotoFinder()]);
  return { body: successBody(people.map((p) => ({ ...p, photo: photo(p.notionPageId) ?? null })), requestId) };
});
