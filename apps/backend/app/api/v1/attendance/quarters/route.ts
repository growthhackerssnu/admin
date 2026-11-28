import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { attendanceAccess, canEditAttendance, getAttendance, saveQuarterDates } from "@/nut/lib/attendance";
import { ApiError, successBody } from "@/nut/lib/errors";
import { dateString, parseBody } from "@/nut/lib/respond";

// 쿼터 기간(벌금 기간) 한쪽 끝을 바꾼다. 끝을 바꾸면 다음 쿼터 시작이, 시작을 바꾸면 앞 쿼터 끝이 따라 바뀐다
// (쿼터 사이에 빈틈·겹침이 없다). 기록은 그대로이고 쿼터 묶음·합계·명단만 바뀐다.
export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.union([
      z.object({ quarter: z.string(), start: dateString }),
      z.object({ quarter: z.string(), end: dateString }),
    ]),
  );
  const problem = await saveQuarterDates(body.quarter, body);
  if (problem) throw new ApiError("BAD_REQUEST", problem);
  return { body: successBody(await getAttendance(body.quarter, canEditAttendance(member)), requestId) };
}, attendanceAccess);
