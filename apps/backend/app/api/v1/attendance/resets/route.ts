import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { attendanceAccess, canEditAttendance, clearPenalties, getAttendance, undoLastClear } from "@/nut/lib/attendance";
import { successBody } from "@/nut/lib/errors";
import { dateString, parseBody } from "@/nut/lib/respond";

// 쿼터 중 벌점 초기화: POST로 그 날짜까지 초기화, DELETE로 그 쿼터의 가장 최근 초기화를 되돌린다.
// 쿼터가 바뀌면 벌점은 저절로 새로 시작한다(src/nut/lib/attendance.ts의 resetsInQuarter).
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ quarter: z.string().optional(), through: dateString }));
  await clearPenalties(body.through);
  return { body: successBody(await getAttendance(body.quarter, canEditAttendance(member)), requestId), status: 201 };
}, attendanceAccess);

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ quarter: z.string().optional() }));
  await undoLastClear(body.quarter);
  return { body: successBody(await getAttendance(body.quarter, canEditAttendance(member)), requestId) };
}, attendanceAccess);
