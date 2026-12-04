import { NextResponse, type NextRequest } from "next/server";
import { baseUrl, resourceMetadata } from "@/portal/lib/mcp/oauth";

// MCP 보호 자원 메타데이터(RFC 9728). /.well-known/oauth-protected-resource와 …/api/mcp 둘 다.
export function GET(req: NextRequest) {
  return NextResponse.json(resourceMetadata(baseUrl(req)), { headers: { "Access-Control-Allow-Origin": "*" } });
}
