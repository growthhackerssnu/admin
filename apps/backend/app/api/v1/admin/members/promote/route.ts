import { withApiHandler } from "@/portal/lib/apiHandler";
import { requireAdmin } from "@/portal/lib/auth";
import { ApiError, successBody } from "@/portal/lib/errors";
import { withIdempotency } from "@/portal/lib/idempotency";
import { bulkDeactivateSchema } from "@/portal/lib/validation/admin";

// POST /api/v1/admin/members/promote — 관리자(admin)로 올린다. 마스터 계정만 할 수 있다.
// 관리자에게는 운영팀 직책이 없으므로 직책·팀을 지운다. 마스터 계정 자체는 대상이 될 수 없다.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  requireAdmin(member);
  if (!member.master) throw new ApiError("FORBIDDEN", "관리자로 올리기는 마스터 계정만 할 수 있습니다.");

  const parsed = bulkDeactivateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "입력값을 확인하세요.");
  const { memberIds } = parsed.data;

  return withIdempotency(req, member, "POST /admin/members/promote", parsed.data, async (tx) => {
    const targets = await tx.member.findMany({ where: { id: { in: memberIds } } });
    if (targets.length !== memberIds.length) throw new ApiError("NOT_FOUND", "존재하지 않는 회원이 포함되어 있습니다.");
    if (targets.some((t) => t.master)) throw new ApiError("FORBIDDEN", "마스터 계정은 바꿀 수 없습니다.");

    await tx.memberOpsRole.deleteMany({ where: { memberId: { in: memberIds } } });
    await tx.member.updateMany({ where: { id: { in: memberIds } }, data: { role: "admin", legacyOpsRole: null } });
    const updated = await tx.member.findMany({ where: { id: { in: memberIds } } });
    return { status: 200, body: successBody({ items: updated.map((m) => ({ id: m.id, role: m.role })) }, requestId) };
  });
});
