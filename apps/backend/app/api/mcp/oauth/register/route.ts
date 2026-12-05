import { NextResponse, type NextRequest } from "next/server";
import { registerClient } from "@/portal/lib/mcp/oauth";

// OAuth 동적 클라이언트 등록(RFC 7591). claude.ai·Claude Code가 처음 연결할 때 부른다.
export async function POST(req: NextRequest) {
  try {
    return NextResponse.json(await registerClient(await req.json().catch(() => null)), { status: 201 });
  } catch {
    return NextResponse.json({ error: "invalid_redirect_uri" }, { status: 400 });
  }
}
