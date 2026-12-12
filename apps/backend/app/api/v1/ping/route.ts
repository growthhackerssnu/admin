import { withApiHandler } from "@/nut/lib/apiHandler";
import { successBody } from "@/nut/lib/errors";

export const GET = withApiHandler(async (_req, { member, requestId }) => ({
  body: successBody({ ok: true, app: "nut", member: { id: member.id, displayName: member.displayName, role: member.role } }, requestId),
}), { allow: () => true, message: "" }); // 로그인 확인용 — 출석체크만 쓰는 준회원도 부른다.
