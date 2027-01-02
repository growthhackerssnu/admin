import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { formSpec } from "@/hr/lib/recruitForm";

// 미리 만들어 두면 지원 기간이 빌드 때 값으로 굳는다.
export const dynamic = "force-dynamic";

// GET /api/v1/apply — 온라인 지원서의 문항·파일 칸·기간. 로그인 없이.
export const GET = withPublicApiHandler(async (_req, { requestId }) => ({ body: successBody(formSpec(), requestId) }));
