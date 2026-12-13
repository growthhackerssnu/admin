import type { Prisma } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { resendableCompanyWhere } from "./resend";

type Member = Pick<MemberWithOpsRoles, "id" | "role" | "opsRoles">;

export function requireExternalReader(member: Member) {
  if (
    member.role !== "admin" &&
    (member.role !== "acting" || !hasOpsRole(member, "external_lead", "external_member"))
  ) throw new ApiError("FORBIDDEN", "대외협력 업무 접근 권한이 없습니다.");
}

// 대외협력 팀장 권한(관리자 포함). 화면의 canManage도 이것 하나로 내려 버튼과 서버 규칙을 맞춘다.
export const isExternalLead = (member: Member) =>
  member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "external_lead"));

export function requireExternalLead(member: Member) {
  if (!isExternalLead(member))
    throw new ApiError("FORBIDDEN", "대외협력 팀장 권한이 필요합니다.");
}

export function requireReviewOwner(member: Member, ownerId: string | null) {
  requireExternalReader(member);
  if (!ownerId || ownerId !== member.id)
    throw new ApiError("OWNER_CONFLICT", "배정 담당자만 이 후보를 수정할 수 있습니다.");
}

/**
 * 배정할 수 있는 후보. 보낸 적 없는 기업과, 오래전에 보내 답이 없어 다시 보낼 기업(재전송)을 함께 둔다.
 * 검토·메시지 준비를 마치고 보내기 전에 미배정으로 돌린 후보(returnedAt)도 — 준비한 업무를 그대로 넘겨받는다.
 */
export const assignableCandidateWhere = (now = new Date()): Prisma.CandidateWhereInput => ({
  reviewOwnerId: null,
  autoExcludedAt: null,
  OR: [
    { researchStatus: "ready", reviewStatus: "unreviewed", company: resendableCompanyWhere(now) },
    { returnedAt: { not: null } },
  ],
});
