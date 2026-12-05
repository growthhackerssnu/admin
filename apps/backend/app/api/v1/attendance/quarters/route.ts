import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { attendanceAccess, canStartQuarter, getAttendance, saveQuarterDates, startNextQuarter } from "@/nut/lib/attendance";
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
  return { body: successBody(await getAttendance(body.quarter, member), requestId) };
}, attendanceAccess);

// 새 쿼터 시작: 지금 쿼터를 start 전날로 끝내고 다음 쿼터를 연다(총무·부회장·관리자만).
export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!canStartQuarter(member)) throw new ApiError("FORBIDDEN", "새 쿼터는 총무·부회장·관리자만 시작할 수 있습니다.");
  const body = await parseBody(req, z.object({ start: dateString }));
  const result = await startNextQuarter(body.start);
  if ("problem" in result) throw new ApiError("BAD_REQUEST", result.problem);
  return { body: successBody(await getAttendance(result.key, member), requestId), status: 201 };
}, attendanceAccess);
