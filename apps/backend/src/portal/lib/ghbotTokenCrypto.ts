import { createHash } from "node:crypto";

// 예전에 관리자 화면에서 발급한 API 키(ghbot_…)의 해시. MCP가 Bearer 키를 확인할 때만 쓴다(mcp/oauth.ts).
// 발급 화면은 없앴다 — 새 연결은 로그인(OAuth)으로 한다. 이미 나간 키는 당분간 받는다.
export function hashGhbotToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
