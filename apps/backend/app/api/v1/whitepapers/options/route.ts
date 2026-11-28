import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { getProjectsSchema, notionErrorMessage } from "@/hr/lib/projectNotion";

// GET /api/v1/whitepapers/options — 프로젝트 만들기·수정 폼의 기술분류(Notion multi_select 옵션)와
// 산업 분류(기업 DB rollup이라 옵션 목록이 없어 기존 프로젝트에 쓰인 값) 선택지.
export const GET = withListupApiHandler(async () => {
  try {
    const [schema, list] = await Promise.all([getProjectsSchema(), getWhitepaperList()]);
    const industry = [...new Set(list.flatMap((w) => w.industry))].sort((a, b) => a.localeCompare(b, "ko"));
    return { body: { data: { technology: schema.technologyOptions, industry } } };
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "선택지를 읽"));
  }
});
