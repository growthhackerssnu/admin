import { useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { supabase } from "../../../lib/supabase";
import { useKeepWarm } from "../../../lib/useKeepWarm";
import ReviewWorkspace from "./ReviewWorkspace";
import { LiveReviewRepository } from "./liveRepository";
import { SettingsPage } from "./SettingsPage";
import { createPreviewSettingsRepository } from "./previewSettings";
import { LiveHistoryRepository } from "./liveHistoryRepository";
import { SalesHome } from "../../sales/SalesHome";
import { SalesPipeline } from "../../sales/SalesPipeline";
import { SalesDeal } from "../../sales/SalesDeal";
import { legacySalesRedirect, lensOf } from "../../sales/salesRoutes";

export default function LiveReviewWorkspace() {
  const [params] = useSearchParams();
  const repository = useMemo(() => {
    try { return new LiveReviewRepository(); }
    catch (error) { return error instanceof Error ? error : new Error("연결 설정을 확인해주세요."); }
  }, []);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const historyRepository = useMemo(() => {
    try { return new LiveHistoryRepository(); }
    catch (error) { return error instanceof Error ? error : new Error("연결 설정을 확인해주세요."); }
  }, []);
  useEffect(() => {
    let active = true;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setAuthenticated(Boolean(session));
    });
    void supabase.auth.getSession().then(({ data: result }) => {
      if (active) setAuthenticated(Boolean(result.session));
    }).catch(() => { if (active) setAuthenticated(false); });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  useKeepWarm(authenticated === true);
  // 설정의 새 주소는 view=settings이고, 예전 주소 view=operations도 같은 페이지를 연다.
  const settingsView = ["settings", "operations"].includes(params.get("view") ?? "");
  const previewSettings = useMemo(() => createPreviewSettingsRepository(), []);
  if (params.get("reviewPreview") === "1")
    return settingsView ? <SettingsPage repository={previewSettings} /> : <ReviewWorkspace />;
  if (repository instanceof Error) return <main role="alert">{repository.message}</main>;
  if (historyRepository instanceof Error) return <main role="alert">{historyRepository.message}</main>;
  if (authenticated === null) return <main role="status">로그인 확인 중…</main>;
  if (!authenticated) return <Navigate to="/login" replace />;
  // 설정·자동 제외된 기업은 사이드바 대외협력 묶음의 항목이라, 페이지가 직접 다른 화면과 같은 AppShell을 그린다.
  if (settingsView) return <SettingsPage repository={repository} excluded={repository} />;
  // 자동 제외된 기업은 대협 설정의 탭이 됐다(예전 주소도 그리로).
  if (params.get("view") === "auto-excluded") return <Navigate to={{ search: "?view=settings&section=excluded" }} replace />;
  // 예전 기업 탭·기업 관리·재수주 주소는 파이프라인의 기업 목록으로 옮긴다(salesRoutes.ts). 나머지 주소 값은 그대로.
  const legacy = legacySalesRedirect(params);
  if (legacy) return <Navigate to={{ search: `?${legacy}` }} replace />;
  // 수주 관리(사이드바 대외협력 첫 항목): 오늘 할 일 · 파이프라인(시즌 보드 / 기업 목록) · 컨택 상세.
  // 기업 목록은 예전 기업 관리 화면이라 ReviewWorkspace가 그린다.
  if (params.get("view") === "sales") return <SalesHome />;
  if (params.get("view") === "sales-pipeline" && lensOf(params) === "board") return <SalesPipeline />;
  if (params.get("view") === "sales-deal") return <SalesDeal />;
  return <ReviewWorkspace repository={repository} liveHistoryRepository={historyRepository} />;
}
