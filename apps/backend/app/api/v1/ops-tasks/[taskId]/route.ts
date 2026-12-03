import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { deleteTask, updateTask } from "@/opsTasks/tasks";
import { taskBody } from "@/opsTasks/validation";

// 할 일 고치기(완료 체크 포함)·지우기. 담당자·만든 사람·관리자만.

export const PATCH = withApiHandler<{ taskId: string }>(async (req, { member, requestId, params }) => {
  const parsed = taskBody.partial().extend({ status: z.enum(["todo", "doing", "done"]).optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  const { taskId } = await params;
  await updateTask(member, taskId, parsed.data);
  return { body: successBody({ id: taskId }, requestId) };
});

export const DELETE = withApiHandler<{ taskId: string }>(async (_req, { member, requestId, params }) => {
  const { taskId } = await params;
  await deleteTask(member, taskId);
  return { body: successBody({ id: taskId }, requestId) };
});
