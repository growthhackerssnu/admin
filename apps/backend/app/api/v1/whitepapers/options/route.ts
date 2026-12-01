import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { getCompaniesSchema, getProjectsSchema, mergeNames, notionErrorMessage } from "@/hr/lib/projectNotion";

// GET /api/v1/whitepapers/options — 프로젝트 만들기·수정 폼의 기술분류(Projects DB multi_select 옵션)와
// 산업 분류(Companies DB multi_select 옵션 + 기존 프로젝트에 쓰인 값) 선택지. 폼에서 새 이름을 쓰면
// Notion이 옵션을 만들고 스키마 캐시를 비워 다음에 여기서 보인다.
export const GET = withListupApiHandler(async () => {
  try {
    const [schema, companies, list] = await Promise.all([
      getProjectsSchema(),
      getCompaniesSchema().catch((err) => {
        console.error("[whitepapers/options] Companies DB 스키마 읽기 실패", err);
        return null;
      }),
      getWhitepaperList(),
    ]);
    const industry = mergeNames(companies?.industryOptions ?? [], list.flatMap((w) => w.industry)).sort((a, b) =>
      a.localeCompare(b, "ko"),
    );
    return { body: { data: { technology: schema.technologyOptions, industry } } };
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "선택지를 읽"));
  }
});
