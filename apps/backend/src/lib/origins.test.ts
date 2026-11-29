import { describe, expect, it } from "vitest";
import { allowOrigin } from "./origins";

describe("allowOrigin", () => {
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
});
