import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { CONTRACT_STATUSES, CONTRACT_TYPES, RULE_KEY, deleteContract, saveContract } from "@/nut/lib/contracts";
import { setTaxInput } from "@/nut/lib/taxRepository";
import { dateString, overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 프로젝트 금액(계약). 프로젝트(dh.past_projects)의 재무 면이라 새로 만들 때 pastProjectId가 꼭 있어야 한다
// (saveContract가 확인한다). 쓰기는 apiHandler가 총무·admin만 통과시킨다.
const amount = z.number().int().nonnegative("금액은 0 이상이어야 합니다.");
const contract = z.object({
  periodId: z.string().optional(),
  name: z.string().trim().min(1, "이름을 입력하세요."),
  type: z.enum(CONTRACT_TYPES),
  status: z.enum(CONTRACT_STATUSES),
  supplyAmount: amount,
  // 개인 계약(법인화 전). 빠지면 새 행은 false, 고칠 때는 그대로.
  personal: z.boolean().optional(),
  // 내부 프로젝트(받는 돈 없음). 빠지면 새 행은 false, 고칠 때는 그대로.
  internal: z.boolean().optional(),
  contractDate: dateString.nullable(),
  schedule: z.array(z.object({ date: dateString, supply: amount })).max(24),
  payoutMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "지급 달을 YYYY-MM으로 입력하세요.").nullable(),
  memberCount: z.number().int().positive().nullable(),
  incomeLineId: z.string().nullable().optional(),
  // 입금 반기(nut.finance_periods.id, 비우면 규칙)와 실제 입금일. 빠지면 그대로.
  receiptPeriodId: z.string().regex(/^\d{4}-[12]h$/, "반기를 고르세요.").nullable().optional(),
  receivedOn: dateString.nullable().optional(),
  note: z.string().trim().nullable(),
  pastProjectId: z.string().nullable().optional(),
  ledgerIds: z.array(z.string()).max(200).optional(),
});

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, contract);
  const periodId = await saveContract(await periodFrom(body.periodId), body);
  return { body: await overviewBody(periodId, member, requestId), status: 201 };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, contract.extend({ id: z.string() }));
  const periodId = await saveContract(await periodFrom(body.periodId), body);
  return { body: await overviewBody(periodId, member, requestId) };
});

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, z.object({ id: z.string() }));
  return { body: await overviewBody(await deleteContract(body.id), member, requestId) };
});

// 학회 몫(%)·원천징수율(%) 한 칸. value가 null이면 기본값으로 되돌린다. 규칙은 반기와 무관하게 하나다.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({ periodId: z.string().optional(), key: z.string().regex(RULE_KEY), value: z.number().min(0).max(100).nullable() }),
  );
  await setTaxInput(body.key, body.value);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
