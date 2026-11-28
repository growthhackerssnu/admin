import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { attendanceAccess, canEditAttendance, getAttendance, periodForQuarter, saveRule, SETTING_KEYS } from "@/nut/lib/attendance";
import { ApiError, successBody } from "@/nut/lib/errors";
import { parseBody } from "@/nut/lib/respond";

// 출석체크 벌점·벌금 기준(반기별) 한 칸을 바꾼다. 보고 있는 쿼터가 속한 반기의 기준이 바뀌고,
// 그 반기의 기록 벌점이 바로 다시 계산된다.
export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({
      quarter: z.string().optional(),
      key: z.enum(SETTING_KEYS as [string, ...string[]]),
      value: z.number().int().min(0, "0 이상으로 입력하세요."),
    }),
  );
  if (body.key === "session-minutes" && body.value === 0) throw new ApiError("BAD_REQUEST", "세션 길이는 1분 이상입니다.");
  const periodId = await periodForQuarter(body.quarter);
  if (!periodId) throw new ApiError("BAD_REQUEST", "이 쿼터가 속한 NUT 반기가 없어서 기준을 바꿀 수 없습니다.");
  await saveRule(periodId, body.key, body.value);
  return { body: successBody(await getAttendance(body.quarter, canEditAttendance(member)), requestId) };
}, attendanceAccess);
