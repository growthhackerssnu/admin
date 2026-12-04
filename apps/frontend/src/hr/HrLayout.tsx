import { useLayoutEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ScreenBoundary } from "@/components/ui/screen-boundary";
import { ShellHost } from "@/components/ui/app-shell";
import "./theme.css";

// Route group styling only. Root ConfigProvider owns the shared theme, including portals.
export default function HrLayout() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    document.body.classList.add("hr-theme-active");
    return () => document.body.classList.remove("hr-theme-active");
  }, []);
  return (
    <div className="hr-theme">
      <ShellHost>
        {/* 화면 하나의 오류는 본문 자리에서만 보이고 사이드바는 남는다. */}
        <ScreenBoundary resetKey={pathname}>
          <Outlet />
        </ScreenBoundary>
      </ShellHost>
    </div>
  );
}
