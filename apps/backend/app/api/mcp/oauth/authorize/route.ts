import { NextResponse, type NextRequest } from "next/server";
import { allowedRedirect, getClient } from "@/portal/lib/mcp/oauth";

// 인가 요청 → admin 화면(/mcp/connect)으로 보낸다. 거기서 구글 로그인 + "허용"을 누르면 approve가 코드를 만든다.
const APP = process.env.ADMIN_APP_URL ?? "https://admin.ghsnu.com";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const client = await getClient(p.get("client_id") ?? "");
  const redirectUri = p.get("redirect_uri") ?? "";
  if (!client || !client.redirect_uris.includes(redirectUri) || !allowedRedirect(redirectUri)) {
    return NextResponse.json({ error: "invalid_client" }, { status: 400 });
  }
  if (p.get("response_type") !== "code" || p.get("code_challenge_method") !== "S256" || !p.get("code_challenge")) {
    const back = new URL(redirectUri);
    back.searchParams.set("error", "invalid_request");
    if (p.get("state")) back.searchParams.set("state", p.get("state")!);
    return NextResponse.redirect(back);
  }
  const next = new URL(`${APP}/mcp/connect`);
  for (const k of ["client_id", "redirect_uri", "state", "code_challenge"]) if (p.get(k)) next.searchParams.set(k, p.get(k)!);
  if (client.client_name) next.searchParams.set("client_name", client.client_name);
  return NextResponse.redirect(next);
}
