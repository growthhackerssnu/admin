import { waitingRoleMessage } from "@/portal/lib/opsRoles";
import { NextResponse, type NextRequest } from "next/server";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { getAuthenticatedMember } from "./auth";
import { ApiError, errorBody } from "./errors";

export type ApiContext<P = Record<string, string>> = {
  member: MemberWithOpsRoles;
  requestId: string;
  params: P;
};

type RouteResult = { status?: number; body: unknown; headers?: Record<string, string> };
type RouteHandler<P> = (req: NextRequest, ctx: ApiContext<P>) => Promise<RouteResult>;

// 모든 app/api/v1/**/route.ts가 이 래퍼로 감싼다:
// - requestId 생성
// - 인증(인증된 멤버 범위)
// - ApiError -> 표준 에러 봉투 변환, 그 외 예외는 INTERNAL_ERROR로 흡수
export function withApiHandler<P = Record<string, string>>(handler: RouteHandler<P>) {
  return async (req: NextRequest, routeCtx: { params: P }) => {
    const requestId = crypto.randomUUID();
    let authed: unknown = null;
    try {
      const member = await getAuthenticatedMember(req);
      authed = member;
      const result = await handler(req, { member, requestId, params: routeCtx.params });
      return NextResponse.json(result.body, { status: result.status ?? 200 });
    } catch (err) {
      // 다음 기수(인수인계 전) 직책 때문에 막힌 것이면 그렇게 알려 준다(opsRoles.ts waitingRoleMessage).
      if (err instanceof ApiError && err.status === 403) err.message = waitingRoleMessage(authed, err.message) ?? err.message;
      if (err instanceof ApiError) {
        return NextResponse.json(errorBody(err, requestId), { status: err.status });
      }
      console.error(`[${requestId}]`, err);
      const fallback = new ApiError("INTERNAL_ERROR", "예기치 못한 오류가 발생했습니다.");
      return NextResponse.json(errorBody(fallback, requestId), { status: fallback.status });
    }
  };
}

type PublicContext<P> = { requestId: string; params: P };
type PublicRouteHandler<P> = (req: NextRequest, ctx: PublicContext<P>) => Promise<RouteResult>;

// 로그인 전(가입 신청/OTP 검증) 엔드포인트용 — 인증을 요구하지 않는다는 점만
// withApiHandler와 다르고, requestId·에러 봉투 처리는 동일하다.
export function withPublicApiHandler<P = Record<string, string>>(handler: PublicRouteHandler<P>) {
  return async (req: NextRequest, routeCtx: { params: P }) => {
    const requestId = crypto.randomUUID();
    try {
      const result = await handler(req, { requestId, params: routeCtx.params });
      return NextResponse.json(result.body, { status: result.status ?? 200, headers: result.headers });
    } catch (err) {
      if (err instanceof ApiError) {
        return NextResponse.json(errorBody(err, requestId), { status: err.status });
      }
      console.error(`[${requestId}]`, err);
      const fallback = new ApiError("INTERNAL_ERROR", "예기치 못한 오류가 발생했습니다.");
      return NextResponse.json(errorBody(fallback, requestId), { status: fallback.status });
    }
  };
}
