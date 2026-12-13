import { createGetAuthenticatedMember, getSupabaseAuthClient } from "@dhbot/auth";
import { ApiError } from "./errors";
import { prisma } from "@/lib/prisma";
import { applyViewAs, hasOpsRole, memberWithOpsRoles, opsRolesForRequest, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";

const authenticate = createGetAuthenticatedMember<MemberWithOpsRoles>({
  findByEmail: (email) => prisma.member.findUnique({ where: { email }, include: memberWithOpsRoles }),
  markLogin: (id, supabaseUserId) => prisma.member.update({ where: { id }, data: { supabaseUserId, lastLoginAt: new Date() }, include: memberWithOpsRoles }),
  toError: (code, message) => new ApiError(code as "UNAUTHENTICATED" | "FORBIDDEN", message),
  getSupabaseClient: getSupabaseAuthClient,
  viewAs: applyViewAs,
  deny: ["alumni"],
  messages: {
    notMember: "이 계정은 NUT 접근 권한이 없습니다. 관리자에게 문의하세요.",
    deniedRole: "NUT는 admin과 acting 계정만 사용할 수 있습니다.",
  },
});

// 직책은 보기(GET)엔 모든 기수 것, 바꾸는 요청엔 운영 기수 것만 쓴다(opsRolesForRequest).
export const getAuthenticatedMember = async (req: Request) => opsRolesForRequest(req, await authenticate(req));

// 학회비·예산·청구서·프로젝트(/api/v1/finance/*)는 admin과 운영팀 직책이 있는 acting만 본다.
// 직책 없는 acting(에듀세션 준회원)은 NUT에서 출석체크만 쓴다(roleNav NO_TEAM_HIDDEN과 같다).
export function canReadFinance(member: MemberWithOpsRoles) {
  return member.role === "admin" || member.opsRoles.length > 0;
}

// 세금(/nut/tax, /api/v1/finance/tax)은 admin·회장·부회장·총무만(roleNav TEAM_APPS.nutTax와 같다).
export function canSeeTax(member: MemberWithOpsRoles) {
  return member.role === "admin" || hasOpsRole(member, "president", "vice_president", "treasurer");
}
