import { NextResponse, type NextRequest } from "next/server";
import { waitingRoleMessage, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { getAuthenticatedMember } from "../auth";
import { ApiError } from "../errors";
import { errorBody } from "./errors";
import { LlmLimitExceededError } from "./aiUsage";

export type ListupApiContext<P = Record<string, string>> = {
  member: MemberWithOpsRoles;
  requestId: string;
  params: P;
};

type RouteResult = { status?: number; body: unknown; headers?: Record<string, string> };
type RouteHandler<P> = (req: NextRequest, ctx: ListupApiContext<P>) => Promise<RouteResult>;

// 리스트업 신규 경로 전용 래퍼. 기존 발송 경로는 src/lib/apiHandler.ts를 쓴다.
//
// 차이는 두 가지뿐이다:
//   1. 성공 응답에 requestId를 붙이지 않는다 — 리스트업 봉투는 오류에만 싣는다.
//   2. 오류를 리스트업 봉투(details)로 렌더링한다.
//
// 인증은 같은 getAuthenticatedMember를 쓴다. 인증 계층까지 두 벌로 만들 이유는 없다.
export function withListupApiHandler<P = Record<string, string>>(handler: RouteHandler<P>) {
  return async (req: NextRequest, routeCtx: { params: P }) => {
    const requestId = crypto.randomUUID();
    let authed: unknown = null;
    try {
      const start = performance.now();
      const member = await getAuthenticatedMember(req);
      authed = member;
      const authDone = performance.now();
      const result = await handler(req, { member, requestId, params: routeCtx.params });
      // 브라우저 DevTools > Network > Timing에서 인증과 핸들러 시간을 나눠 볼 수 있다.
      const timing = `auth;dur=${Math.round(authDone - start)}, handler;dur=${Math.round(performance.now() - authDone)}`;
      return NextResponse.json(result.body, {
        status: result.status ?? 200,
        headers: { "Server-Timing": timing, ...result.headers },
      });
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
