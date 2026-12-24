import { NextResponse, type NextRequest } from "next/server";
import { baseUrl, memberFromBearer } from "@/portal/lib/mcp/oauth";
import { callTool, TOOLS } from "@/portal/lib/mcp/tools";

// admin MCP 서버(Streamable HTTP, 상태 없음 — 요청마다 JSON으로 답한다). ghbot을 대신한다.
// 인증: OAuth 액세스 토큰(claude.ai 커넥터) 또는 admin이 발급한 ghbot 토큰(Claude Code 등).
export const dynamic = "force-dynamic";
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export async function POST(req: NextRequest) {
  const member = await memberFromBearer(req.headers.get("authorization"));
  if (!member) {
    return NextResponse.json(fail(null, -32001, "로그인이 필요합니다."), {
      status: 401,
      headers: { "WWW-Authenticate": `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource${req.nextUrl.pathname}"` },
    });
  }
  const body = (await req.json().catch(() => null)) as Rpc | Rpc[] | null;
  if (!body) return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 });
  const handle = async (msg: Rpc) => {
    switch (msg.method) {
      case "initialize": {
        const asked = String(msg.params?.protocolVersion ?? "");
        return ok(msg.id, {
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: "gh-admin", version: "1.0.0" },
          instructions: [
            "그로스해커스(서울대 비즈니스 데이터 분석 학회) 운영 시스템 admin의 데이터를 읽는 도구들이다. 그로스해커스·GH·학회 운영(회원, 수주/컨택/기업, 미팅, 프로젝트, 할 일, 예산, 출석·지각·벌금, 노션 문서, 드라이브 자료)에 대한 질문은 먼저 이 도구로 답한다.",
            "DB·파일·웹에 직접 접근하려 하지 말고 이 도구를 쓴다. 도구 결과가 전부다(권한 밖 데이터는 일부러 빠져 있다).",
            "고르는 법: 분기·단계별 수주 → list_deals, 한 기업 자세히 → get_company, 미팅·일정 → upcoming_schedule, 지각·결석·벌금 → attendance, 운영진·직책 → list_members, 회원 프로필·경력 → search_people, 회원 직무·학과·팀·기수별 인원수 → people_stats, 비슷한 과거 프로젝트·노하우 → find_similar_projects 후 get_project_whitepaper(백서 본문·참여자), 프로젝트 수주 기록 → list_projects, 내 일 → my_tasks, 예산 → budget_status, 회의록·가이드 → search_notion/fetch_notion_page, 정관·자료 → search_drive/read_drive_file.",
            "결과의 url은 admin 화면 링크다. 답에 함께 준다. 쓰기(수정·발송)는 할 수 없다.",
          ].join("\n"),
        });
      }
      case "ping":
        return ok(msg.id, {});
      case "tools/list":
        return ok(msg.id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
      case "tools/call":
        return ok(msg.id, await callTool(String(msg.params?.name ?? ""), (msg.params?.arguments ?? {}) as Record<string, unknown>, member));
      default:
        return fail(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  };
  const list = Array.isArray(body) ? body : [body];
  // 알림(id 없음)은 답하지 않는다.
  const answers = (await Promise.all(list.map((m) => (m.id === undefined ? null : handle(m))))).filter(Boolean);
  if (!answers.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? answers : answers[0]);
}

export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
export const DELETE = GET;
