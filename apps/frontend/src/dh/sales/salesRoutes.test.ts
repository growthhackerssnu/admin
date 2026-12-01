import { dhHref, viewOfPath } from "@/dh/dhRoutes";
import { describe, expect, it } from "vitest";
import { companyListKind, legacySalesRedirect, lensHref, sharedFiltersOf } from "./salesRoutes";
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
    expect(salesPath.companies("c1")).toBe("/dh/sales/pipeline?lens=companies&historyCompany=c1");
    expect(salesPath.pipeline("27-1Q")).toBe("/dh/sales/pipeline?season=27-1Q");
  });
});

describe("두 보기가 같이 쓰는 필터", () => {
  const p = new URLSearchParams("view=sales-pipeline&season=27-1Q&q=토스&owner=m-2&prio=top&historyCompany=c1&projects=with");
  it("보기를 바꿔도 검색어·담당자·우선순위는 남고, 열린 기업·목록 범위는 남지 않는다", () => {
    expect(lensHref(p, "companies")).toBe("/dh/sales/pipeline?lens=companies&q=%ED%86%A0%EC%8A%A4&owner=m-2&prio=top");
    expect(lensHref(new URLSearchParams("view=sales-pipeline&lens=companies&owner=m-2&season=27-1Q"), "board")).toBe(
      "/dh/sales/pipeline?season=27-1Q&owner=m-2",
    );
  });
  it("주소에서 읽는다(없으면 전체)", () => {
    expect(sharedFiltersOf(p)).toEqual({ query: "토스", owner: "m-2", top: true });
    expect(sharedFiltersOf(new URLSearchParams())).toEqual({ query: "", owner: "all", top: false });
  });
});

describe("대외협력 경로 주소", () => {
  it("예전 ?view 주소를 경로 주소로 옮기고, 경로에서 보기를 읽는다", () => {
    expect(dhHref("view=sales")).toBe("/dh/sales");
    expect(dhHref("view=settings&section=templates")).toBe("/dh/settings?section=templates");
    expect(dhHref("view=auto-excluded")).toBe("/dh/settings?section=excluded");
    expect(dhHref("view=contact-history&q=a")).toBe("/dh/sales/pipeline?q=a&lens=companies");
    expect(dhHref("view=messages&candidate=c1")).toBe("/dh/discovery?candidate=c1&view=messages");
    expect(dhHref("view=review")).toBe("/dh/discovery");
    expect(viewOfPath("/dh/sales/deal")).toBe("sales-deal");
    expect(viewOfPath("/dh/discovery")).toBeNull();
  });
});
