import { afterEach, describe, expect, it, vi } from "vitest";
import { allowOrigin } from "./origins";

describe("allowOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("ghsnu.com은 공개 사이트 GET만 허용한다", () => {
    expect(allowOrigin("https://ghsnu.com", "/api/v1/site", "GET")).toBe(true);
    expect(allowOrigin("https://ghsnu.com", "/api/v1/site/people/abc", "OPTIONS")).toBe(true);
    expect(allowOrigin("https://ghsnu.com", "/api/v1/site", "PUT")).toBe(false);
    expect(allowOrigin("https://ghsnu.com", "/api/v1/nut/contracts", "GET")).toBe(false);
    expect(allowOrigin("https://ghsnu.com", "/api/v1/sites-admin", "GET")).toBe(false);
  });
  it("admin.ghsnu.com은 그대로 전부 허용한다", () => {
    expect(allowOrigin("https://admin.ghsnu.com", "/api/v1/nut/contracts", "POST")).toBe(true);
    expect(allowOrigin("https://evil.com", "/api/v1/site", "GET")).toBe(false);
  });
  it("지원서 API는 사이트에서 쓰기도 되고, Vercel 미리보기는 preview 리비전에서만 받는다", () => {
    expect(allowOrigin("https://ghsnu.com", "/api/v1/apply/me", "PUT")).toBe(true);
    expect(allowOrigin("https://ghsnu.com", "/api/v1/apply-x", "PUT")).toBe(false);
    expect(allowOrigin("https://evil.com", "/api/v1/apply", "GET")).toBe(false);
    expect(allowOrigin("https://ghsnu-git-x.vercel.app", "/api/v1/apply/me", "PUT")).toBe(false);
    vi.stubEnv("PREVIEW_REVISION", "1");
    expect(allowOrigin("https://ghsnu-git-x.vercel.app", "/api/v1/apply/me", "PUT")).toBe(true);
    expect(allowOrigin("https://ghsnu-git-x.vercel.app", "/api/v1/nut/contracts", "GET")).toBe(false);
    expect(allowOrigin("https://x.vercel.app.evil.com", "/api/v1/apply/me", "PUT")).toBe(false);
  });
});
