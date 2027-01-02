import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { createLedgerEntry, deleteLedgerEntry, setLedgerOverseas, setLedgerPayMethod, setLedgerTaxInvoice, updateLedgerEntry } from "@/nut/lib/financeRepository";
import { PAY_METHODS } from "@/nut/lib/payMethod";
import { dateString, overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

const taxClass = z.enum(["non_taxable_gain", "taxable_gain", "tax_deductible_expense", "non_tax_deductible_expense", "tax"]);
const entry = z.object({
  date: dateString,
  type: z.enum(["income", "expense"]),
  bucket: z.string().trim().min(1, "항목을 고르세요."),
  // 지출의 예산 항목 id. 이름을 바꿔도 이 거래가 그 항목에 남는다. 없으면 bucket 이름으로 찾는다.
  budgetNodeId: z.string().nullish(),
  detail: z.string().trim().min(1, "내용을 입력하세요."),
  amount: z.number().finite().nonnegative("금액은 0 이상이어야 합니다."),
  claimant: z.string().trim().nullish(),
  claimantPersonId: z.string().trim().nullish(),
  note: z.string().trim().nullish(),
  taxClass,
  // 팀지원비·기술지원비·운영팀 지원비면 어느 팀 돈인지. null이면 연결 해제.
  teamId: z.string().nullish(),
  // 프로젝트 금액(계약): 수입이면 받은 돈, 지출이면 팀원 용역비. null이면 연결 해제.
  contractId: z.string().nullish(),
});

const payMethod = z.enum(PAY_METHODS);

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(req, entry.extend({ periodId: z.string().optional(), payMethod: payMethod.nullish() }));
  const periodId = await createLedgerEntry(await periodFrom(body.periodId), { ...body, source: "Manual" });
  return { body: await overviewBody(periodId, member, requestId), status: 201 };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const { id, overseas, payMethod: pay, taxInvoice, ...input } = await parseBody(
    req,
    // periodId: 다른 반기 예산으로 옮긴다(날짜는 그대로).
    entry.partial().extend({ id: z.string().min(1), periodId: z.string().optional(), overseas: z.boolean().optional(), taxInvoice: z.boolean().optional(), payMethod: payMethod.optional() }),
  );
  if (overseas !== undefined) await setLedgerOverseas(id, overseas);
  if (pay !== undefined) await setLedgerPayMethod(id, pay);
  // 개인카드로 바꾸면 체크가 풀리므로 결제 수단 다음에 적는다.
  if (taxInvoice !== undefined) await setLedgerTaxInvoice(id, taxInvoice);
  return { body: await overviewBody(await updateLedgerEntry(id, input), member, requestId) };
});

export const DELETE = withApiHandler(async (req, { member, requestId }) => {
  const { id } = await parseBody(req, z.object({ id: z.string().min(1) }));
  return { body: await overviewBody(await deleteLedgerEntry(id), member, requestId) };
});
