import "antd/dist/reset.css";
import "@dhbot/ui-shell/src/app.css";
// 실제 앱(main.tsx)과 같은 공통 CSS — 사이드바 폭·레이아웃이 실제 화면과 같게 보이도록.
import "../../../design-system/globals.css";
import "../../../lib/brand.css";
import "../../../design-system/workspace.css";
import "../../../design-system/layout.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useSearchParams } from "react-router-dom";
import ReviewWorkspace from "./ReviewWorkspace";
import { SettingsPage } from "./SettingsPage";
import { createPreviewSettingsRepository } from "./previewSettings";
import { AutoExcludedPage } from "./AutoExcludedPage";
import type { LiveReviewRepository } from "./liveRepository";
import { setThemePreference } from "../../../lib/theme";

// 개발 화면 전용: ?theme=dark|light|system으로 테마를 바로 고른다(스크린샷 확인용).
const themeParam = new URLSearchParams(window.location.search).get("theme");
if (themeParam) setThemePreference(themeParam);

// settingsRole=member로 권한 없는 화면을 확인할 수 있다.
const settingsRepositories = {
  lead: createPreviewSettingsRepository(true),
  member: createPreviewSettingsRepository(false),
};
// 자동 제외된 기업 화면 확인용 예시 목록(복원은 화면에서만 사라진다).
const autoExcludedPreview = {
  loadAutoExcluded: async () => [
    { id: "ex-1", name: "바이오젠랩", summary: "항체 신약 후보물질 개발", category: "신약 개발", source: "TIPS", reason: "업종 제외" },
    { id: "ex-2", name: "나노칩스", summary: "차세대 반도체 소자 설계", category: "반도체", source: "TIPS", reason: "업종 제외" },
  ],
  restoreAutoExcluded: async () => {},
} as unknown as LiveReviewRepository;
function DevRoot() {
  const [params] = useSearchParams();
  if (["settings", "operations"].includes(params.get("view") ?? ""))
    return (
      <SettingsPage
        repository={
          settingsRepositories[
            params.get("settingsRole") === "member" ? "member" : "lead"
          ]
        }
      />
    );
  if (params.get("view") === "auto-excluded") return <AutoExcludedPage repository={autoExcludedPreview} />;
  return <ReviewWorkspace />;
}

// Local development entry for the real React review screen; no auth guard or live API.
createRoot(document.getElementById("root")!).render(
  <StrictMode><BrowserRouter><DevRoot /></BrowserRouter></StrictMode>,
);
