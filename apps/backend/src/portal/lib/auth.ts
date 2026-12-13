import type { Member } from "@/generated/prisma";
import { createGetAuthenticatedMember, getSupabaseAuthClient } from "@dhbot/auth";
import { prisma } from "@/lib/prisma";
import { applyViewAs, memberWithOpsRoles, opsRolesForRequest, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "./errors";

// 인증 정책(검사 순서, 거부 조건, 최근 접속 갱신 시점)은 @dhbot/auth에 한 벌만
// 있다. 여기서는 이 앱에만 해당하는 것 — Prisma 접근, ApiError, 거부 대상 — 만
// 주입한다. 규칙: docs/db/conventions.md §5.2
//
// admin.ghsnu.com 루트 경험(로그인·가입·회원 관리)은 role 전부(admin/acting/
// alumni)를 상대한다 — dh 도메인(src/dh/lib/auth.ts)과 달리 alumni를 막지 않는다(deny 없음).
// alumni도 로그인해서 /me로 자기 role을 알아야 어디로 갈지(hr) 정할 수 있고,
// admin 화면의 명단에도 alumni가 나와야 한다.
const authenticate = createGetAuthenticatedMember<MemberWithOpsRoles>({
  findByEmail: (email) => prisma.member.findUnique({ where: { email }, include: memberWithOpsRoles }),
  markLogin: (id, supabaseUserId) =>
    prisma.member.update({ where: { id }, data: { supabaseUserId, lastLoginAt: new Date() }, include: memberWithOpsRoles }),
  toError: (code, message) => new ApiError(code, message),
  getSupabaseClient: getSupabaseAuthClient,
  viewAs: applyViewAs,
  messages: {
    notMember: "이 계정은 admin.ghsnu.com 접근 권한이 없습니다. 관리자에게 문의하세요.",
  },
});

// 직책은 보기(GET)엔 모든 기수 것, 바꾸는 요청엔 운영 기수 것만 쓴다(opsRolesForRequest).
export const getAuthenticatedMember = async (req: Request) => opsRolesForRequest(req, await authenticate(req));

// 회원 명단 조회·role 변경·비활성화는 admin role인지만 직접 확인한다 —
// acting에게도 열어줄 이유가 없는 완전히 다른 종류의 권한이다.
// 관리자 화면(회원 관리·API 키·비용): 관리자 계정과 회장·부회장. 관리자로 올리기·관리자 계정 건드리기는 각 API가 따로 막는다.
export const canManageAdmin = (member: Member & { opsRoles?: { opsRole: string }[] }) =>
  member.role === "admin" ||
  (member.role === "acting" && (member.opsRoles ?? []).some((r) => r.opsRole === "president" || r.opsRole === "vice_president"));

// 회원 초대(POST /admin/members): 관리자 화면을 쓰는 사람(관리자·회장·부회장)과 HR 팀장.
export const canInviteMembers = (member: Member & { opsRoles?: { opsRole: string }[] }) =>
  canManageAdmin(member) || (member.opsRoles ?? []).some((r) => r.opsRole === "hr_lead");

export function requireAdmin(member: Member & { opsRoles?: { opsRole: string }[] }) {
  if (!canManageAdmin(member)) {
    throw new ApiError("FORBIDDEN", "관리자만 접근할 수 있습니다.");
  }
}

// 로그인 성공 직후 어디로 보낼지 — admin은 회원 관리, acting은 대협봇(dh),
// alumni는 그핵드인(hr). 프로덕션에서는 Vercel 배포 하나가 같은 origin 아래 /dh, /hr로
// rewrite하므로 상대 경로면 충분하다(로컬에서 앱별로 다른 포트로 띄울 때는
// 프론트의 VITE_DH_URL/VITE_HR_URL로 오버라이드한다).
export function redirectPathFor(role: Member["role"]): string {
  if (role === "admin") return "/admin/members";
  if (role === "acting") return "/dh/discovery";
  return "/hr/directory";
}
