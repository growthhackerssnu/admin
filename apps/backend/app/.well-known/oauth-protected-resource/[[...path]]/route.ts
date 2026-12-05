import { NextResponse, type NextRequest } from "next/server";
import { baseUrl, resourceMetadata } from "@/portal/lib/mcp/oauth";

// MCP 보호 자원 메타데이터(RFC 9728). /.well-known/oauth-protected-resource와 …/api/mcp 둘 다.
// 자원 주소는 물어본 경로를 따른다(/mcp 또는 /api/mcp). 클라이언트가 연결한 주소와 같아야 한다.
export function GET(req: NextRequest, { params }: { params: { path?: string[] } }) {
  const path = params.path?.length ? `/${params.path.join("/")}` : "/api/mcp";
  return NextResponse.json(resourceMetadata(baseUrl(req), path), { headers: { "Access-Control-Allow-Origin": "*" } });
}
