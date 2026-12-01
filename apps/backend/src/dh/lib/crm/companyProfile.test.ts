import { describe, expect, it } from "vitest";
import { companyProfile, safeHttpUrl } from "./companyProfile";

const company = { product: " 예지보전 SaaS ", domain: "manufacturing", websiteUrl: null, canonicalDomain: "kdpai.example.com", industryCodes: ["std:BIO_MED", "i12:BIO_MED", "i12:BIO"] };
const ev = (id: string, url: string, title: string | null = null) => ({ id, url, title, sourceKey: "web", publishedAt: null });

describe("companyProfile", () => {
  it("묶는다: 주장은 카테고리 순서, 출처는 링크로, 산업은 한국어 이름(모르면 코드)", () => {
    const p = companyProfile(
      company,
      {
        createdAt: new Date("2026-11-30T00:00:00Z"),
        missingInformation: ["고객사 수"],
        claims: [
          { id: "b", category: "recent_change", content: "시리즈B", basis: "reported_fact", evidenceIds: ["e2"] },
          { id: "a", category: "product_service", content: "센서 데이터 SaaS", basis: "inference", evidenceIds: ["e1", "missing"] },
        ],
      },
      [ev("e1", "https://kdpai.example.com/about", "회사 소개"), ev("e2", "javascript:alert(1)"), ev("e3", "https://news.example.com/x")],
    );
    expect(p.summary).toBe("예지보전 SaaS");
    expect(p.website).toBe("https://kdpai.example.com/");
    expect(p.industries).toEqual(["manufacturing", "바이오·의료", "BIO_MED", "생명·신약"]);
    expect(p.claims.map((c) => c.category)).toEqual(["product_service", "recent_change"]);
    expect(p.claims[0]!.sources).toEqual([{ url: "https://kdpai.example.com/about", title: "회사 소개" }]);
    expect(p.claims[1]!.sources).toEqual([]); // javascript: 주소는 버린다
    expect(p.sources.map((s) => [s.url, s.cited])).toEqual([
      ["https://kdpai.example.com/about", true],
      ["https://news.example.com/x", false],
    ]);
    expect(p.sources[1]!.title).toBe("news.example.com");
    expect(p.missing).toEqual(["고객사 수"]);
    expect(p.researchedAt).toBe("2026-11-30T00:00:00.000Z");
  });

  it("조사가 없으면 빈 값", () => {
    const p = companyProfile({ product: null, domain: null, websiteUrl: null, canonicalDomain: null, industryCodes: [] }, null, []);
    expect(p).toEqual({ summary: null, website: null, domain: null, industries: [], researchedAt: null, missing: [], claims: [], sources: [] });
  });

  it("domain과 같은 산업 코드는 한 번만", () => {
    const p = companyProfile({ ...company, domain: "manufacturing", industryCodes: ["std:MANUFACTURING", "std:IOT"] }, null, []);
    expect(p.industries).toEqual(["manufacturing", "IOT"]);
  });
  it("safeHttpUrl", () => {
    expect(safeHttpUrl("ftp://x")).toBeNull();
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl("http://a.com/b")).toBe("http://a.com/b");
  });
});
