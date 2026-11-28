import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedMember } from "@/hr/lib/auth";
import { ApiError, errorBody } from "@/hr/lib/errors";
import { fetchQuestFile, requireQuestAccess } from "@/hr/lib/quests";

// GET /api/v1/quests/files/:id — 퀘스트 파일 하나를 드라이브에서 받아 흘려준다. 목록에 있는 id만
// 허용한다. 응답이 파일이라 withApiHandler 대신 직접 인증한다. 프런트는 Authorization을 붙여
// fetch한 뒤 blob URL로 연다(주소에 토큰을 싣지 않는다).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const requestId = crypto.randomUUID();
  try {
    requireQuestAccess(await getAuthenticatedMember(req));
    return await fetchQuestFile(params.id);
  } catch (error) {
    if (error instanceof ApiError) return NextResponse.json(errorBody(error, requestId), { status: error.status });
    console.error(`[${requestId}] quest file`, error instanceof Error ? error.message : error);
    return NextResponse.json(errorBody(new ApiError("INTERNAL_ERROR", "파일을 받지 못했습니다."), requestId), { status: 502 });
  }
}
