import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { requireRecruitAccess, savePoolEntry } from "@/hr/lib/recruit";

// PUT /api/v1/recruit/interviewer-pool/:memberId — 면접관 한 명의 { roles?, unavailable? }. 지원자 검토를 볼 수 있는 사람은
// 자기 불가 시간을, 관리자와 HR 팀장은 누구의 역할·불가 시간이든 바꾼다(세부 권한은 savePoolEntry).
export const PUT = withApiHandler<{ memberId: string }>(async (req, { member, requestId, params }) => {
  requireRecruitAccess(member);
  return { body: successBody(await savePoolEntry(member, params.memberId, await req.json().catch(() => null)), requestId) };
});
