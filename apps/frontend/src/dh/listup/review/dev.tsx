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
import { setThemePreference } from "../../../lib/theme";

// 개발 화면 전용: ?theme=dark|light|system으로 테마를 바로 고른다(스크린샷 확인용).
const themeParam = new URLSearchParams(window.location.search).get("theme");
if (themeParam) setThemePreference(themeParam);

// settingsRole=member로 권한 없는 화면을 확인할 수 있다.
const settingsRepositories = {
  lead: createPreviewSettingsRepository(true),
  member: createPreviewSettingsRepository(false),
};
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
  return <ReviewWorkspace />;
}

// Local development entry for the real React review screen; no auth guard or live API.
createRoot(document.getElementById("root")!).render(
  <StrictMode><BrowserRouter><DevRoot /></BrowserRouter></StrictMode>,
);
