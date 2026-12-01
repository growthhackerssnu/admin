import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { successBody } from "@/nut/lib/errors";
import {
  createRefundAccounts,
  deleteRefundAccount,
  deleteRefundAccounts,
  saveRefundAccount,
} from "@/nut/lib/financeRepository";
import { getRefundCandidates, refundAccountInput, refundDeleteBody, refundSaveBody } from "@/nut/lib/refundAccounts";
import { canEditFinance, overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 회원 환급 계좌. 쓰기는 apiHandler가 총무·admin만 통과시킨다.

// 빈 칸을 만들 명단(활동 회원·그핵드인). 이것도 총무·admin만 본다.
export const GET = withApiHandler(
  async (_req, { requestId }) => ({ body: successBody(await getRefundCandidates(), requestId) }),
  { allow: (member) => canEditFinance(member), message: "환급 계좌는 총무와 관리자만 볼 수 있습니다." },
);

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, refundSaveBody);
  if ("accounts" in body) await createRefundAccounts(body.accounts);
  else await saveRefundAccount(body);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId), status: 201 };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, refundAccountInput.extend({ id: z.string(), periodId: z.string().optional() }));
  await saveRefundAccount(body);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, refundDeleteBody);
  if ("ids" in body) await deleteRefundAccounts(body.ids);
  else await deleteRefundAccount(body.id);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
