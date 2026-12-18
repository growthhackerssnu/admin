import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { PAY_METHODS } from "@/nut/lib/payMethod";
import { actOnClaim } from "@/nut/lib/financeRepository";
import { dateString, overviewBody, parseBody } from "@/nut/lib/respond";

// 청구서는 Slack 워크플로로 들어온다(/api/slack/events). 여기선 승인·반려(삭제)·지급,
// 그리고 결제 수단(법인카드/개인카드/법인계좌이체) 고치기만.
export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.discriminatedUnion("type", [
      z.object({ id: z.string(), type: z.literal("approve"), bucket: z.string().trim().optional(), budgetNodeId: z.string().optional() }),
      z.object({ id: z.string(), type: z.literal("reject") }),
      z.object({ id: z.string(), type: z.literal("card"), payMethod: z.enum(PAY_METHODS) }),
      z.object({ id: z.string(), type: z.literal("taxInvoice"), value: z.boolean() }),
      z.object({ id: z.string(), type: z.literal("overseas"), value: z.boolean() }),
      z.object({ id: z.string(), type: z.literal("pay"), date: dateString, bucket: z.string().trim().optional(), budgetNodeId: z.string().optional(), teamId: z.string().nullish(), contractId: z.string().nullish() }),
    ]),
  );
  const { id, ...action } = body;
  return { body: await overviewBody(await actOnClaim(id, action, member.id), member, requestId) };
});
