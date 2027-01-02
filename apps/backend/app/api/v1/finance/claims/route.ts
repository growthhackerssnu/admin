import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { PAY_METHODS } from "@/nut/lib/payMethod";
import { actOnClaim, resolvePeriodId } from "@/nut/lib/financeRepository";
import { dateString, overviewBody, parseBody } from "@/nut/lib/respond";

// 청구서는 Slack 워크플로로 들어온다(/api/slack/events). 여기선 승인·반려(삭제)·지급,
// 그리고 결제 수단(법인카드/개인카드/법인계좌이체) 고치기만.
export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    // view: 보고 있는 반기. 청구서가 다른 반기 예산이어도 보던 화면을 돌려준다.
    z.object({ view: z.string().optional() }).and(z.discriminatedUnion("type", [
      z.object({ id: z.string(), type: z.literal("approve"), bucket: z.string().trim().optional(), budgetNodeId: z.string().optional() }),
      z.object({ id: z.string(), type: z.literal("reject") }),
      z.object({ id: z.string(), type: z.literal("card"), payMethod: z.enum(PAY_METHODS) }),
      z.object({ id: z.string(), type: z.literal("taxInvoice"), value: z.boolean() }),
      z.object({ id: z.string(), type: z.literal("overseas"), value: z.boolean() }),
      z.object({ id: z.string(), type: z.literal("pay"), date: dateString, periodId: z.string().min(1).optional(), bucket: z.string().trim().optional(), budgetNodeId: z.string().optional(), teamId: z.string().nullish(), contractId: z.string().nullish() }),
      // 어느 반기 예산에서 나갈 돈인지
      z.object({ id: z.string(), type: z.literal("period"), periodId: z.string().min(1) }),
    ])),
  );
  const { id, view, ...action } = body;
  const viewId = view ? await resolvePeriodId(view) : null;
  const periodId = await actOnClaim(id, action, member.id);
  return { body: await overviewBody(viewId ?? periodId, member, requestId) };
});
