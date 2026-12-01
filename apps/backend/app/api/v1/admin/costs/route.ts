import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { requireAdmin } from "@/portal/lib/auth";
import { ApiError, successBody } from "@/portal/lib/errors";
import { estimateMonthToDateCosts } from "@/portal/lib/costs";
import { getLlmLimit, setLlmMonthlyLimit } from "@/dh/lib/listup/aiUsage";

async function llmLimitBody() {
  const limit = await getLlmLimit();
  return {
    limitUsd: limit.limitUsd,
    spentUsd: limit.spentUsd,
    alerted: limit.alertedMonth === limit.month,
  };
}

// GET /api/v1/admin/costs?month=YYYY-MM — 그 달(기본 이번 달) 서버(GCP)·LLM(Gemini) 추정 비용과 LLM 월 한도.
// 청구서가 아니라 사용량 × 단가 추정이다(src/portal/lib/costs.ts).
export const GET = withApiHandler(async (req, { member, requestId }) => {
  requireAdmin(member);
  const month = new URL(req.url).searchParams.get("month");
  const now = new Date();
  if (month && (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > now.toISOString().slice(0, 7))) {
    throw new ApiError("VALIDATION_ERROR", "month는 지난 달이나 이번 달(YYYY-MM)이어야 합니다.");
  }
  const [costs, llmLimit] = await Promise.all([
    estimateMonthToDateCosts(now, month ?? undefined),
    llmLimitBody(),
  ]);
  return { body: successBody({ ...costs, llmLimit }, requestId) };
});

// null이면 한도 없음.
const Body = z.object({ limitUsd: z.number().finite().min(0).nullable() });

// PUT /api/v1/admin/costs — LLM 월 한도(USD) 변경.
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireAdmin(member);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError("VALIDATION_ERROR", "한도는 0 이상의 숫자이거나 비워 두어야 합니다.", {
      fieldErrors: { limitUsd: "한도는 0 이상의 숫자이거나 비워 두어야 합니다." },
    });
  }
  await setLlmMonthlyLimit(parsed.data.limitUsd);
  return { body: successBody(await llmLimitBody(), requestId) };
});
