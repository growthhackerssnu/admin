import { describe, expect, it } from "vitest";
import { companyListKind, legacySalesRedirect } from "./salesRoutes";
import { salesPath } from "./salesApi";

const go = (search: string) => legacySalesRedirect(new URLSearchParams(search))?.toString() ?? null;

describe("예전 수주 관리·기업 관리 주소", () => {
  it("기업 탭(sales-companies)은 파이프라인의 기업 목록으로, 열려 있던 기업은 그대로", () => {
    expect(go("view=sales-companies&historyCompany=c1")).toBe("view=sales-pipeline&historyCompany=c1&lens=companies");
  });
  it("기업 관리(contact-history)도 같은 곳으로", () => {
    expect(go("view=contact-history")).toBe("view=sales-pipeline&lens=companies");
  });
  it("재수주(collaboration-history)는 프로젝트 있음 필터로", () => {
    expect(go("view=collaboration-history&historyCompany=c4")).toBe("view=sales-pipeline&historyCompany=c4&lens=companies&projects=with");
  });
  it("파이프라인·오늘 할 일·컨택 상세·신규 발굴은 그대로", () => {
    for (const s of ["view=sales-pipeline&season=27-1Q", "view=sales", "view=sales-deal&id=e1", "view=review", ""]) expect(go(s)).toBeNull();
  });
  it("옮긴 주소는 기업 목록 범위를 다시 고른다", () => {
    const kind = (s: string) => companyListKind(legacySalesRedirect(new URLSearchParams(s))!);
    expect(kind("view=sales-companies")).toBe("contact-history");
    expect(kind("view=collaboration-history")).toBe("collaboration-history");
    expect(companyListKind(new URLSearchParams("view=sales-pipeline"))).toBeNull();
  });
  it("앱 안 링크도 새 주소를 쓴다", () => {
    expect(salesPath.companies("c1")).toBe("/dh?view=sales-pipeline&lens=companies&historyCompany=c1");
    expect(salesPath.pipeline("27-1Q")).toBe("/dh?view=sales-pipeline&season=27-1Q");
  });
});
