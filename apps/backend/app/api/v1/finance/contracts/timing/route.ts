import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { QUARTER_ID, setPartQuarters } from "@/nut/lib/contracts";
import { overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

const quarter = z.string().regex(QUARTER_ID, "분기를 고르세요.").nullable().optional();

// 부가세·인건비·원천세가 나가는 분기를 따로 정한다. null이면 따라간다(부가세·인건비는 대금, 원천세는 인건비). 응답은 보고 있는 반기(periodId)의 화면 데이터.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({ periodId: z.string().optional(), id: z.string(), vatQuarter: quarter, payoutQuarter: quarter, withholdingQuarter: quarter }),
  );
  await setPartQuarters(body.id, body);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
