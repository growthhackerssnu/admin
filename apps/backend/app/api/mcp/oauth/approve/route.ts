import { z } from "zod";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { approve } from "@/portal/lib/mcp/oauth";

// /mcp/connect에서 로그인한 회원이 "허용"을 누르면 부른다 → 인가 코드를 붙인 돌아갈 주소.
const schema = z.object({ clientId: z.string().min(1), redirectUri: z.string().url(), state: z.string().optional(), codeChallenge: z.string().min(43) });

export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!member.active || (member.role !== "acting" && member.role !== "admin")) throw new ApiError("FORBIDDEN", "활동 중인 회원만 연결할 수 있습니다.");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "연결 요청을 확인하세요.");
  try {
    return { body: successBody({ redirect: await approve(member.id, parsed.data) }, requestId) };
  } catch {
    throw new ApiError("VALIDATION_ERROR", "연결 요청이 만료됐거나 잘못됐습니다. Claude에서 다시 연결하세요.");
  }
});
