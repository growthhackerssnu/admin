import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { moveReceipt, QUARTER_ID } from "@/nut/lib/contracts";
import { dateString, overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 입금 시기 옮기기(프로젝트 탭의 입금 칸). receiptQuarter("2027-1q")가 있으면 그 분기, 없으면 receiptPeriodId 반기, 둘 다 null이면 규칙으로.
// receivedOn은 계약 반기에 미리 받을 때의 입금일(선택). 응답은 보고 있는 반기(periodId)의 화면 데이터.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({
      periodId: z.string().optional(),
      id: z.string(),
      receiptPeriodId: z.string().regex(/^\d{4}-[12]h$/, "반기를 고르세요.").nullable(),
      receiptQuarter: z.string().regex(QUARTER_ID, "분기를 고르세요.").nullable().optional(),
      receivedOn: dateString.nullable().optional(),
    }),
  );
  await moveReceipt(body.id, body.receiptPeriodId, body.receivedOn ?? null, body.receiptQuarter ?? null);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
