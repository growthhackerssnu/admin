import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams, type NavigateOptions } from "react-router-dom";

// 대외협력 화면 주소. 사이드바 묶음과 같은 계층으로 /dh 아래에 둔다.
//   /dh/discovery               신규 기업 발굴(안의 보기: ?view=messages·collection)
//   /dh/sales                   수주 관리 · 오늘 할 일
//   /dh/sales/pipeline          파이프라인(시즌 보드, ?lens=companies면 기업 목록)
//   /dh/sales/recontact         재컨택할 곳(지난 기업 다시 연락)
//   /dh/sales/deal              컨택 상세(?company=&id=)
//   /dh/settings                대협 설정(?section=)
//   /dh/projects(/:id)          프로젝트(라우트는 main.tsx)
// 화면 코드는 예전처럼 ?view= 값으로 갈린다. 주소의 경로를 view로 바꿔 읽고(useDhParams), 쓸 때는 다시 경로로 바꾼다(dhHref).
// 예전 주소(/dh?view=sales 등)는 DhEntry가 새 주소로 옮긴다.

const PATH_OF_VIEW: Record<string, string> = {
  sales: "/dh/sales",
  "sales-pipeline": "/dh/sales/pipeline",
  "sales-recontact": "/dh/sales/recontact",
  "sales-deal": "/dh/sales/deal",
  settings: "/dh/settings",
};
export const DISCOVERY_PATH = "/dh/discovery";

/** 경로가 정하는 보기. 신규 기업 발굴(또는 모르는 경로)이면 null — 주소의 ?view를 쓴다. */
export function viewOfPath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  return Object.entries(PATH_OF_VIEW).find(([, p]) => p === path)?.[0] ?? null;
}

/** ?view=… 주소 값을 새 경로 주소로. 예전 보기 이름도 여기서 옮긴다. */
export function dhHref(input: URLSearchParams | string): string {
  const params = new URLSearchParams(input);
  let view = params.get("view");
  params.delete("view");
  if (view === "operations") view = "settings";
  if (view === "auto-excluded") {
    view = "settings";
    params.set("section", "excluded");
  }
  // 예전 기업 탭·기업 관리·재수주 → 파이프라인의 기업 목록.
  if (view === "sales-companies" || view === "contact-history" || view === "collaboration-history") {
    if (view === "collaboration-history") params.set("projects", "with");
    params.set("lens", "companies");
    view = "sales-pipeline";
  }
  let path = view ? PATH_OF_VIEW[view] : undefined;
  if (!path) {
    path = DISCOVERY_PATH;
    if (view && view !== "review") params.set("view", view);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** useSearchParams와 같지만, 경로가 정하는 보기를 ?view에 넣어 주고, 바꿀 때는 경로 주소로 옮긴다. */
export function useDhParams(): [
  URLSearchParams,
  (next: URLSearchParams | ((current: URLSearchParams) => URLSearchParams), options?: NavigateOptions) => void,
] {
  const [raw] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const params = useMemo(() => {
    const view = viewOfPath(pathname);
    const next = new URLSearchParams(raw);
    if (view) next.set("view", view);
    return next;
  }, [raw, pathname]);
  const set = useCallback(
    (next: URLSearchParams | ((current: URLSearchParams) => URLSearchParams), options?: NavigateOptions) => {
      const value = typeof next === "function" ? next(new URLSearchParams(params)) : next;
      navigate(dhHref(value), options);
    },
    [navigate, params],
  );
  return [params, set];
}
