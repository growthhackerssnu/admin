import { waitingRoleMessage } from "@/portal/lib/opsRoles";
import { NextResponse, type NextRequest } from "next/server";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { getAuthenticatedMember } from "./auth";
import { ApiError, errorBody } from "./errors";
import { LlmLimitExceededError } from "./listup/aiUsage";

export type ApiContext<P = Record<string, string>> = {
  member: MemberWithOpsRoles;
  requestId: string;
  params: P;
};

// headers는 202 응답의 Location처럼 봉투 밖에 실어야 하는 값에 쓴다 (명세 §6.1, §6.6).
type RouteResult = { status?: number; body: unknown; headers?: Record<string, string> };
type RouteHandler<P> = (req: NextRequest, ctx: ApiContext<P>) => Promise<RouteResult>;

// 모든 app/api/v1/**/route.ts가 이 래퍼로 감싼다:
// - requestId 생성
// - 인증(모든 업무 요청은 인증된 멤버 범위)
// - ApiError -> 표준 에러 봉투 변환, 그 외 예외는 INTERNAL_ERROR로 흡수
export function withApiHandler<P = Record<string, string>>(handler: RouteHandler<P>) {
  return async (req: NextRequest, routeCtx: { params: P }) => {
    const requestId = crypto.randomUUID();
    let authed: unknown = null;
    try {
      const member = await getAuthenticatedMember(req);
      authed = member;
      const result = await handler(req, { member, requestId, params: routeCtx.params });
      // 성공 봉투의 requestId는 여기서 붙인다 (v0.3 §7.1). 오류 봉투는 errorBody가 담는다.
      return NextResponse.json(
        { ...(result.body as Record<string, unknown>), requestId },
        {
          status: result.status ?? 200,
          ...(result.headers ? { headers: result.headers } : {}),
        },
      );
    } catch (err) {
      // 다음 기수(인수인계 전) 직책 때문에 막힌 것이면 그렇게 알려 준다(opsRoles.ts waitingRoleMessage).
      if (err instanceof ApiError && err.status === 403) err.message = waitingRoleMessage(authed, err.message) ?? err.message;
      if (err instanceof ApiError) {
        return NextResponse.json(errorBody(err, requestId), { status: err.status });
      }
      console.error(`[${requestId}]`, err);
      // 월 LLM 한도에 막힌 호출은 이유를 그대로 보여준다(관리자가 [비용] 탭에서 한도를 올린다).
      const fallback =
        err instanceof LlmLimitExceededError
          ? new ApiError("SERVICE_UNAVAILABLE", err.message, { retryable: false })
          : new ApiError("INTERNAL_ERROR", "예기치 못한 오류가 발생했습니다.");
      return NextResponse.json(errorBody(fallback, requestId), { status: fallback.status });
    }
  };
}
