import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { deleteIncomePlaceholder, saveIncomePlaceholder } from "@/nut/lib/financeRepository";
import { overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 수입 계획의 더미 프로젝트(아직 이을 계약이 없을 때 숫자만). 쓰기는 apiHandler가 총무·admin만 통과시킨다.
const placeholder = z.object({
  periodId: z.string().optional(),
  groupName: z.string().trim().min(1),
  name: z.string().trim().min(1, "이름을 입력하세요."),
  amount: z.number().int().nonnegative("금액은 0 이상이어야 합니다."),
});

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, placeholder);
  const periodId = await saveIncomePlaceholder(await periodFrom(body.periodId), body);
  return { body: await overviewBody(periodId, member, requestId), status: 201 };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, placeholder.extend({ id: z.string() }));
  const periodId = await saveIncomePlaceholder(await periodFrom(body.periodId), body);
  return { body: await overviewBody(periodId, member, requestId) };
});

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ id: z.string() }));
  return { body: await overviewBody(await deleteIncomePlaceholder(body.id), member, requestId) };
});
