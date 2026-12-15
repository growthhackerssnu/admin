import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { hashGhbotToken } from "@/portal/lib/ghbotTokenCrypto";
import { memberWithOpsRoles, withCurrentOpsRoles, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";

// admin MCP의 OAuth(claude.ai·Claude Code 커넥터용). 상태는 ghbot이 쓰던 ghbot.oauth_entries에
// "mcp:" 접두로 둔다(키에는 원문 대신 SHA-256만). 로그인은 admin 구글 로그인 + "허용"(프론트 /mcp/connect).
//   client:<id>       동적 등록한 클라이언트
//   code:<sha>        인가 코드(5분, 1회용)
//   access:<sha>      액세스 토큰(1시간)
//   refresh:<sha>     리프레시 토큰(90일, 쓰면 새로 발급)
const ACCESS_TTL = 60 * 60;
const REFRESH_TTL = 90 * 24 * 60 * 60;
const CODE_TTL = 5 * 60;

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const key = (kind: string, value: string) => `mcp:${kind}:${kind === "client" ? value : sha256(value)}`;
const secret = (prefix: string) => prefix + randomBytes(32).toString("base64url");

async function get<T>(k: string): Promise<T | null> {
  const row = await prisma.ghbotOauthEntry.findUnique({ where: { key: k } });
  return row && (!row.expiresAt || row.expiresAt > new Date()) ? (row.data as T) : null;
}
async function put(k: string, data: Record<string, unknown>, ttlSeconds?: number) {
  const fields = { data: data as Prisma.InputJsonObject, expiresAt: ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null };
  await prisma.ghbotOauthEntry.upsert({ where: { key: k }, create: { key: k, ...fields }, update: fields });
}
/** 꺼내면서 지운다(DELETE … RETURNING): 같은 코드·리프레시 토큰을 동시에 써도 한쪽만 받는다. */
async function take<T>(k: string): Promise<T | null> {
  const rows = await prisma.$queryRaw<{ data: unknown; expires_at: Date | null }[]>`
    DELETE FROM "ghbot"."oauth_entries" WHERE "key" = ${k} RETURNING "data", "expires_at"`;
  const row = rows[0];
  return row && (!row.expires_at || row.expires_at > new Date()) ? (row.data as T) : null;
}

/**
 * 돌아갈 주소는 Claude(claude.ai·claude.com)와 로컬 도구(Claude Code의 http://localhost)만.
 * 아무 주소나 받으면 "Claude"라는 이름으로 등록한 가짜 클라이언트가 회원의 "허용"으로 토큰을 가져간다.
 */
export function allowedRedirect(u: string): boolean {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === "https:") return url.hostname === "claude.ai" || url.hostname === "claude.com";
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

export type McpClient = { client_id: string; client_name?: string; redirect_uris: string[] };

export async function registerClient(body: unknown): Promise<McpClient & Record<string, unknown>> {
  const input = (body ?? {}) as { client_name?: unknown; redirect_uris?: unknown };
  const redirects = Array.isArray(input.redirect_uris) ? input.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  const ok = redirects.length > 0 && redirects.length <= 5 && redirects.every(allowedRedirect);
  if (!ok) throw new Error("invalid_redirect_uri");
  const client: McpClient = {
    client_id: "mcp_" + randomBytes(12).toString("base64url"),
    client_name: typeof input.client_name === "string" ? input.client_name.slice(0, 100) : undefined,
    redirect_uris: redirects,
  };
  await put(key("client", client.client_id), client);
  return { ...client, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
}

export const getClient = (clientId: string) => get<McpClient>(key("client", clientId));

/** 로그인한 회원이 "허용"을 누르면: 인가 코드를 만들고 돌아갈 주소를 준다. */
export async function approve(memberId: string, p: { clientId: string; redirectUri: string; state?: string; codeChallenge: string }) {
  const client = await getClient(p.clientId);
  if (!client || !client.redirect_uris.includes(p.redirectUri) || !allowedRedirect(p.redirectUri)) throw new Error("invalid_client");
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(p.codeChallenge)) throw new Error("invalid_request");
  const code = secret("mcpcode_");
  await put(key("code", code), { memberId, clientId: p.clientId, redirectUri: p.redirectUri, codeChallenge: p.codeChallenge }, CODE_TTL);
  const url = new URL(p.redirectUri);
  url.searchParams.set("code", code);
  if (p.state) url.searchParams.set("state", p.state);
  return url.toString();
}

async function issue(memberId: string, clientId: string) {
  const access = secret("mcpat_");
  const refresh = secret("mcprt_");
  await put(key("access", access), { memberId, clientId }, ACCESS_TTL);
  await put(key("refresh", refresh), { memberId, clientId }, REFRESH_TTL);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL, refresh_token: refresh };
}

const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

/** 토큰 엔드포인트. 실패하면 OAuth 오류 코드(문자열)를 던진다. */
export async function exchange(form: URLSearchParams) {
  const grant = form.get("grant_type");
  const clientId = form.get("client_id") ?? "";
  if (grant === "authorization_code") {
    const row = await take<{ memberId: string; clientId: string; redirectUri: string; codeChallenge: string }>(key("code", form.get("code") ?? ""));
    if (!row || row.clientId !== clientId || row.redirectUri !== form.get("redirect_uri")) throw new Error("invalid_grant");
    if (s256(form.get("code_verifier") ?? "") !== row.codeChallenge) throw new Error("invalid_grant");
    return issue(row.memberId, clientId);
  }
  if (grant === "refresh_token") {
    const row = await take<{ memberId: string; clientId: string }>(key("refresh", form.get("refresh_token") ?? ""));
    if (!row || (clientId && row.clientId !== clientId)) throw new Error("invalid_grant");
    return issue(row.memberId, row.clientId);
  }
  throw new Error("unsupported_grant_type");
}

/** 사용할 수 있는 회원: 활동 중인 액팅·관리자. 알럼나이는 막는다. */
const usable = { active: true, role: { in: ["acting", "admin"] as ("acting" | "admin")[] } };

/**
 * Bearer 토큰 → 회원. OAuth 액세스 토큰(mcpat_) 또는 admin이 발급한 ghbot 토큰(Claude Code 등에 직접 넣는 용도).
 * 매번 회원 상태를 다시 본다(비활성·알럼나이로 바뀌면 바로 막힌다).
 */
// 같은 토큰으로 연달아 부르면(한 질문에 도구 여러 번) 회원 확인을 1분 동안 다시 하지 않는다.
// ponytail: 인스턴스별 메모리 캐시라 폐기·비활성화가 최대 1분 늦게 반영된다. 바로 막아야 하면 서버를 다시 띄운다.
const seen = new Map<string, { member: MemberWithOpsRoles; until: number }>();
const SEEN_MS = 60 * 1000;

export async function memberFromBearer(header: string | null): Promise<MemberWithOpsRoles | null> {
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return null;
  const hit = seen.get(token);
  if (hit && hit.until > Date.now()) return hit.member;
  const member = await lookupBearer(token);
  if (member) {
    if (seen.size > 500) seen.clear();
    seen.set(token, { member, until: Date.now() + SEEN_MS });
  }
  return member;
}

async function lookupBearer(token: string): Promise<MemberWithOpsRoles | null> {
  if (token.startsWith("mcpat_")) {
    const row = await get<{ memberId: string }>(key("access", token));
    if (!row) return null;
    return withCurrentOpsRoles(await prisma.member.findFirst({ where: { id: row.memberId, ...usable }, include: memberWithOpsRoles }));
  }
  const issued = await prisma.ghbotAccessToken.findFirst({
    where: { tokenHash: hashGhbotToken(token), revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }], member: { is: usable } },
    include: { member: { include: memberWithOpsRoles } },
  });
  if (!issued) return null;
  // 마지막 사용 시각(10분에 한 번만 쓴다).
  if (!issued.lastUsedAt || Date.now() - issued.lastUsedAt.getTime() > 10 * 60 * 1000) {
    await prisma.ghbotAccessToken.update({ where: { id: issued.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return issued.member;
}

/** 이 요청이 들어온 공개 주소(Cloud Run·도메인 매핑 뒤에서도 맞게). */
export function baseUrl(req: Request) {
  const headers = req.headers;
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? "localhost:3000";
  // 로컬이 아니면 항상 https(api.ghsnu.com은 프록시를 한 번 더 거쳐 x-forwarded-proto가 http로 올 수 있다).
  const proto = /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
  return `${proto}://${host}`;
}

export function authServerMetadata(base: string) {
  return {
    issuer: base,
    authorization_endpoint: `${base}/api/mcp/oauth/authorize`,
    token_endpoint: `${base}/api/mcp/oauth/token`,
    registration_endpoint: `${base}/api/mcp/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  };
}

export const resourceMetadata = (base: string, path = "/api/mcp") => ({ resource: `${base}${path}`, authorization_servers: [base], bearer_methods_supported: ["header"] });
