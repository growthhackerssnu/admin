import { NextResponse, type NextRequest } from "next/server";
import { exchange } from "@/portal/lib/mcp/oauth";

// 토큰 엔드포인트: 인가 코드(PKCE) 또는 리프레시 토큰 → 새 액세스·리프레시 토큰.
export async function POST(req: NextRequest) {
  const type = req.headers.get("content-type") ?? "";
  const form = type.includes("json") ? new URLSearchParams((await req.json().catch(() => ({}))) as Record<string, string>) : new URLSearchParams(await req.text());
  try {
    return NextResponse.json(await exchange(form), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : "server_error";
    if (code === "server_error") console.error("[mcp token]", error);
    return NextResponse.json({ error: code }, { status: code === "server_error" ? 500 : 400 });
  }
}
