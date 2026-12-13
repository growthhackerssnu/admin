import { waitingRoleMessage } from "@/portal/lib/opsRoles";
import { NextResponse, type NextRequest } from "next/server";
import { canReadFinance, getAuthenticatedMember } from "./auth";
import { Prisma } from "@/generated/prisma";
import { ApiError, errorBody } from "./errors";
import { ClaimStateError, FormulaError, ParameterInUseError } from "./financeRepository";
import { canEditFinance } from "./respond";

type AuthedMember = Awaited<ReturnType<typeof getAuthenticatedMember>>;

type Access = { allow: (member: AuthedMember, method: string) => boolean; message: string | ((method: string) => string) };

// 기본(/api/v1/finance/*): 보기(GET)는 admin과 운영팀 직책이 있는 acting, 그 밖의 모든 요청은 admin·총무만.
// 권한은 여기 한 곳에서만 판단한다. 출석체크·세금처럼 규칙이 다른 라우트는 access로 덮어쓴다.
export const financeAccess: Access = {
  allow: (member, method) => (method === "GET" ? canReadFinance(member) : canEditFinance(member)),
  message: (method) =>
    method === "GET" ? "NUT 학회비 화면은 운영진만 볼 수 있습니다." : "NUT 수정은 총무와 관리자만 할 수 있습니다.",
};

export function withApiHandler(
  // 파일 내려받기처럼 JSON이 아닌 응답은 Response를 그대로 돌려준다.
  handler: (req: NextRequest, context: { member: AuthedMember; requestId: string }) => Promise<{ body: unknown; status?: number } | Response>,
  access: Access = financeAccess,
) {
  return async (req: NextRequest) => {
    const requestId = crypto.randomUUID();
    let authed: unknown = null;
    try {
      const member = await getAuthenticatedMember(req);
      authed = member;
      if (!access.allow(member, req.method)) {
        throw new ApiError("FORBIDDEN", typeof access.message === "string" ? access.message : access.message(req.method));
      }
      const result = await handler(req, { member, requestId });
      if (result instanceof Response) return result;
      return NextResponse.json(result.body, { status: result.status ?? 200 });
    } catch (error) {
      // 다음 기수(인수인계 전) 직책 때문에 막힌 것이면 그렇게 알려 준다(opsRoles.ts waitingRoleMessage).
      if (error instanceof ApiError && error.status === 403) error.message = waitingRoleMessage(authed, error.message) ?? error.message;
      if (error instanceof ApiError) return NextResponse.json(errorBody(error, requestId), { status: error.status });
      // 업무 규칙 위반은 화면에 그대로 보여줄 메시지라 400으로 돌려준다.
      const known =
        error instanceof ClaimStateError || error instanceof ParameterInUseError || error instanceof FormulaError
          ? new ApiError("BAD_REQUEST", error.message)
          : error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025"
            ? new ApiError("NOT_FOUND", "대상을 찾을 수 없습니다. 새로고침 후 다시 시도하세요.")
            : error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
              ? new ApiError("BAD_REQUEST", "같은 이름이 이미 있습니다.")
              : null;
      if (known) return NextResponse.json(errorBody(known, requestId), { status: known.status });
      console.error(`[${requestId}]`, error);
      const fallback = new ApiError("INTERNAL_ERROR", "예기치 못한 오류가 발생했습니다.");
      return NextResponse.json(errorBody(fallback, requestId), { status: 500 });
    }
  };
}
