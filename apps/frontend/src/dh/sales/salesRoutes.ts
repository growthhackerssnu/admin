// 수주 관리 주소. 파이프라인(시즌 보드)과 예전 기업 탭(기업 목록)을 한 화면 "파이프라인"으로 합쳤다.
//   보드:      /dh?view=sales-pipeline
//   기업 목록: /dh?view=sales-pipeline&lens=companies          (프로젝트 있음: &projects=with)
// 예전 주소는 이 화면으로 옮긴다(나머지 주소 값 — season·historyCompany 등 — 은 그대로 둔다).
export type SalesLens = "board" | "companies";

/** 예전 수주 관리·기업 관리 주소면 새 주소를, 아니면 null. */
export function legacySalesRedirect(params: URLSearchParams): URLSearchParams | null {
  const view = params.get("view");
  // sales-companies: 예전 기업 탭. contact-history: 예전 기업 관리. collaboration-history: 예전 재수주(프로젝트 있음).
  if (view !== "sales-companies" && view !== "contact-history" && view !== "collaboration-history") return null;
  const next = new URLSearchParams(params);
  next.set("view", "sales-pipeline");
  next.set("lens", "companies");
  if (view === "collaboration-history") next.set("projects", "with");
  return next;
}

export const lensOf = (params: URLSearchParams): SalesLens => (params.get("lens") === "companies" ? "companies" : "board");

/** 기업 목록 보기면 그 목록 범위(예전 보기 값). 보드면 null. */
export function companyListKind(params: URLSearchParams): "contact-history" | "collaboration-history" | null {
  if (params.get("view") !== "sales-pipeline" || lensOf(params) !== "companies") return null;
  return params.get("projects") === "with" ? "collaboration-history" : "contact-history";
}
