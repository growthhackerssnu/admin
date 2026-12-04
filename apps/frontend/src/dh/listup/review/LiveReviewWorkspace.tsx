import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { dhHref, useDhParams } from "@/dh/dhRoutes";
import { useMemo } from "react";
import { Navigate } from "react-router-dom";
import { useKeepWarm } from "../../../lib/useKeepWarm";
import ReviewWorkspace from "./ReviewWorkspace";
import { LiveReviewRepository } from "./liveRepository";
import { SettingsPage } from "./SettingsPage";
import { createPreviewSettingsRepository } from "./previewSettings";
import { LiveHistoryRepository } from "./liveHistoryRepository";
import { SalesHome } from "../../sales/SalesHome";
import { SalesPipeline } from "../../sales/SalesPipeline";
import { SalesRecontact } from "../../sales/SalesRecontact";
import { SalesDeal } from "../../sales/SalesDeal";
import { companyListKind, legacySalesRedirect, lensOf } from "../../sales/salesRoutes";
import { salesPath } from "../../sales/salesApi";

export default function LiveReviewWorkspace() {
  const role = useAppRole();
  const [params] = useDhParams();
  const repository = useMemo(() => {
    try { return new LiveReviewRepository(); }
    catch (error) { return error instanceof Error ? error : new Error("연결 설정을 확인해주세요."); }
  }, []);
  const historyRepository = useMemo(() => {
    try { return new LiveHistoryRepository(); }
    catch (error) { return error instanceof Error ? error : new Error("연결 설정을 확인해주세요."); }
  }, []);
  // 로그인은 라우트의 RequireApp이 이미 확인했다(여기서 또 확인하면 "로그인 확인 중…" 화면이 한 번 더 깜빡인다).
  useKeepWarm(true);
  // 설정의 새 주소는 view=settings이고, 예전 주소 view=operations도 같은 페이지를 연다.
  const settingsView = ["settings", "operations"].includes(params.get("view") ?? "");
  const previewSettings = useMemo(() => createPreviewSettingsRepository(), []);
  if (params.get("reviewPreview") === "1")
    return settingsView ? <SettingsPage repository={previewSettings} /> : <ReviewWorkspace />;
  if (repository instanceof Error) return <main role="alert">{repository.message}</main>;
  if (historyRepository instanceof Error) return <main role="alert">{historyRepository.message}</main>;
  // 설정·자동 제외된 기업은 사이드바 대외협력 묶음의 항목이라, 페이지가 직접 다른 화면과 같은 AppShell을 그린다.
  if (settingsView) return <SettingsPage repository={repository} excluded={repository} />;
  // 자동 제외된 기업은 대협 설정의 탭이 됐다(예전 주소도 그리로).
  if (params.get("view") === "auto-excluded") return <Navigate to="/dh/settings?section=excluded" replace />;
  // 예전 기업 탭·기업 관리·재수주 주소는 파이프라인의 기업 목록으로 옮긴다(salesRoutes.ts). 나머지 주소 값은 그대로.
  // 기업 목록에서 기업을 고르면(또는 예전 기업 상세 주소) 기업 페이지 = 컨택 상세로 간다. 기업 페이지는 하나다.
  if (companyListKind(params) && params.get("historyCompany"))
    return <Navigate to={salesPath.company(params.get("historyCompany")!)} replace />;
  const legacy = legacySalesRedirect(params);
  if (legacy) return <Navigate to={dhHref(legacy)} replace />;
  // 수주 관리(사이드바 대외협력 첫 항목): 오늘 할 일 · 파이프라인(시즌 보드 / 기업 목록) · 컨택 상세.
  // 기업 목록은 예전 기업 관리 화면이라 ReviewWorkspace가 그린다.
  // 수주 관리 탭(이번 주·파이프라인·재컨택)은 바깥 틀 하나를 같이 써서 탭을 옮겨도 사이드바가 다시 그려지지 않는다.
  const salesTab =
    params.get("view") === "sales" ? <SalesHome /> :
    params.get("view") === "sales-pipeline" && lensOf(params) === "board" ? <SalesPipeline /> :
    params.get("view") === "sales-recontact" ? <SalesRecontact /> : null;
  if (salesTab) return <AppShell role={role} current="dhSales">{salesTab}</AppShell>;
  if (params.get("view") === "sales-deal") return <SalesDeal />;
  return <ReviewWorkspace repository={repository} liveHistoryRepository={historyRepository} />;
}
