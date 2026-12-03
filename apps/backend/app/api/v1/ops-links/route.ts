import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { isHomeTeam } from "@/opsTasks/rules";
import { addLink } from "@/opsTasks/tasks";

// 팀 홈 "자료" 링크 더하기.
const body = z.object({
  team: z.string(),
  title: z.string().trim().min(1, "이름을 입력하세요.").max(200),
  url: z.string().trim().url("주소를 확인하세요.").max(2000),
});

export const POST = withApiHandler(async (req, { member, requestId }) => {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  if (!isHomeTeam(parsed.data.team)) throw new ApiError("VALIDATION_ERROR", "팀을 확인하세요.");
  const link = await addLink(member, parsed.data.team, parsed.data);
  return { body: successBody({ id: link.id }, requestId), status: 201 };
});
