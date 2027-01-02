import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { createIncomeGroup, deleteIncomeGroup, reorderIncomeGroups, updateIncomeGroup } from "@/nut/lib/financeRepository";
import { overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 수입 계획의 대분류. 쓰기는 apiHandler가 총무·admin만 통과시킨다.
const name = z.string().trim().min(1, "이름을 입력하세요.");

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ periodId: z.string().optional(), name }));
  const periodId = await createIncomeGroup(await periodFrom(body.periodId), body.name);
  return { body: await overviewBody(periodId, member, requestId), status: 201 };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.union([
      z.object({ ids: z.array(z.string()).min(1) }),
      z.object({ id: z.string(), name: name.optional(), closed: z.boolean().optional() }),
    ]),
  );
  const periodId =
    "ids" in body ? await reorderIncomeGroups(body.ids) : await updateIncomeGroup(body.id, { name: body.name, closed: body.closed });
  return { body: await overviewBody(periodId, member, requestId) };
});

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ id: z.string() }));
  return { body: await overviewBody(await deleteIncomeGroup(body.id), member, requestId) };
});
