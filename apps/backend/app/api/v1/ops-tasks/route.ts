import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { isHomeTeam } from "@/opsTasks/rules";
import { createTask, teamHome } from "@/opsTasks/tasks";
import { taskBody } from "@/opsTasks/validation";

// 팀 홈(DH·HR·PR). GET ?team=DH — 내 일정·할 일·작년 이맘때. POST — 할 일 추가.


const team = (v: unknown) => {
  if (!isHomeTeam(v)) throw new ApiError("VALIDATION_ERROR", "팀을 확인하세요.");
  return v;
};

export const GET = withApiHandler(async (req, { member, requestId }) => ({
  body: successBody(await teamHome(member, team(req.nextUrl.searchParams.get("team"))), requestId),
}));

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const parsed = taskBody.extend({ team: z.string() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  const task = await createTask(member, { ...parsed.data, team: team(parsed.data.team) });
  return { body: successBody({ id: task.id }, requestId), status: 201 };
});
