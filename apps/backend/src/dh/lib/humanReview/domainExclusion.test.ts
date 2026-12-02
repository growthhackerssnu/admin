import { describe, expect, it } from "vitest";
import { tipsIndustryCodes } from "@/dh/inngest/tips";
import { domainExclusion } from "./domainExclusion";

describe("domain exclusion rule", () => {
  it("excludes drug, semiconductor and material companies without a software code", () => {
    expect(domainExclusion(tipsIndustryCodes(["BIO"], ["BIO_MED"]))?.category).toBe("생명·신약");
    expect(domainExclusion(tipsIndustryCodes(["SEMI"], ["ELEC"]))?.reason).toContain("반도체");
    expect(domainExclusion(tipsIndustryCodes(["MOBILITY"], ["CHEM"]))?.reason).toContain("화학");
  });

  it("keeps boundary companies that also have a software code", () => {
    expect(domainExclusion(tipsIndustryCodes(["AI"], ["BIO_MED"]))).toBeNull();
    expect(domainExclusion(tipsIndustryCodes(["BIO"], ["ICT"]))).toBeNull();
  });

  it("excludes machinery, robot and mobility hardware without a software code", () => {
    expect(domainExclusion(tipsIndustryCodes(["ROBOT"], ["MECH_MAT"]))?.reason).toContain("기계·소재");
    expect(domainExclusion(tipsIndustryCodes(["ROBOT"], ["ICT"]))).toBeNull();
  });

  it("uses the collected summary when there is no software code", () => {
    expect(domainExclusion([], "노바쎄미 시스템 반도체 테스트")?.reason).toContain("반도체");
    expect(domainExclusion([], "옥스머티리얼즈 열관리 소재")?.category).toBe("하드웨어·소재");
    expect(domainExclusion(["i12:AI"], "AI 신약 개발")).toBeNull();
    expect(domainExclusion([], "위튼컴퍼니 바이오메디컬 스킨케어")).toBeNull();
    expect(domainExclusion([], "오아시스 신선식품 새벽배송")).toBeNull();
    expect(domainExclusion([])).toBeNull();
  });
});
