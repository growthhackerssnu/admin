import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { QUARTER_ID, setPartQuarters } from "@/nut/lib/contracts";
import { overviewBody, parseBody, periodFrom } from "@/nut/lib/respond";

const quarter = z.string().regex(QUARTER_ID, "분기를 고르세요.").nullable().optional();

// 부가세·인건비가 나가는 분기를 대금과 따로 정한다. null이면 대금과 같이. 응답은 보고 있는 반기(periodId)의 화면 데이터.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  const body = await parseBody(
    req,
    z.object({ periodId: z.string().optional(), id: z.string(), vatQuarter: quarter, payoutQuarter: quarter }),
  );
  await setPartQuarters(body.id, body);
  return { body: await overviewBody(await periodFrom(body.periodId), member, requestId) };
});
