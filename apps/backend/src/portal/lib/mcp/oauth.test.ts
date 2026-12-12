import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { allowedRedirect } = await import("./oauth");

describe("allowedRedirect", () => {
  it("Claude와 로컬 도구만 받는다", () => {
    expect(allowedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(allowedRedirect("https://claude.com/api/mcp/auth_callback")).toBe(true);
    expect(allowedRedirect("http://localhost:33418/callback")).toBe(true);
    expect(allowedRedirect("http://127.0.0.1:5000/cb")).toBe(true);
  });
  it("다른 곳·속임 주소는 막는다", () => {
    for (const u of [
      "https://evil.example/cb",
      "https://claude.ai.evil.example/cb",
      "https://evil.example/https://claude.ai",
      "https://claude.ai@evil.example/cb",
      "https://user@claude.ai/cb",
      "http://claude.ai/cb",
      "http://localhost.evil.example/cb",
      "javascript:alert(1)",
      "not a url",
    ]) expect(allowedRedirect(u), u).toBe(false);
  });
});
