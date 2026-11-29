import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { moveReceipt } from "@/nut/lib/contracts";
import { dateString, overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

// 입금 반기 옮기기: 프로젝트 탭에서 줄을 다른 반기 묶음으로 끌어 놓을 때. receiptPeriodId가 null이면 규칙으로 되돌린다.
// receivedOn은 계약 반기에 미리 받을 때의 입금일(선택). 응답은 보고 있는 반기(periodId)의 화면 데이터.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({
      periodId: z.string().optional(),
      id: z.string(),
      receiptPeriodId: z.string().regex(/^\d{4}-[12]h$/, "반기를 고르세요.").nullable(),
      receivedOn: dateString.nullable().optional(),
    }),
  );
  await moveReceipt(body.id, body.receiptPeriodId, body.receivedOn ?? null);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
