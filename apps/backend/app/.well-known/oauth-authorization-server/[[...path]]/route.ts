import { NextResponse, type NextRequest } from "next/server";
import { authServerMetadata, baseUrl } from "@/portal/lib/mcp/oauth";

// OAuth 인가 서버 메타데이터(RFC 8414).
export function GET(req: NextRequest) {
  return NextResponse.json(authServerMetadata(baseUrl(req)), { headers: { "Access-Control-Allow-Origin": "*" } });
}
