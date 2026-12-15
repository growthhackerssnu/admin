import { describe, expect, it } from "vitest";
import { logoDomain } from "./companyLogo";

describe("logoDomain", () => {
  it("prefers the canonical domain, then the website, then the first mail domain", () => {
    expect(logoDomain({ canonicalDomain: "dable.io", websiteUrl: "https://x.com", emailDomains: ["y.com"] })).toBe("dable.io");
    expect(logoDomain({ canonicalDomain: null, websiteUrl: "https://x.com", emailDomains: ["y.com"] })).toBe("https://x.com");
    expect(logoDomain({ canonicalDomain: "", websiteUrl: null, emailDomains: ["y.com"] })).toBe("y.com");
    expect(logoDomain({ canonicalDomain: null, websiteUrl: null, emailDomains: [] })).toBeNull();
  });
});
