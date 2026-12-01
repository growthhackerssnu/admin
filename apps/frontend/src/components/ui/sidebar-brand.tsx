import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import appIcon from "@/design-system/assets/brand/GH_APP_ICON.png";
import { SidebarHeader, useSidebar } from "./sidebar";
import "./sidebar-brand.css";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const SHORTCUT = isMac ? "⌘B" : "Ctrl+B";

// 관리자 사이드바 머리: GH 앱 아이콘 + "GH 어드민" + 접기 버튼.
// 접히면 아이콘만 남고, 아이콘에 올리면 펼치기 버튼으로 바뀐다(macOS 사이드바 방식).
export function SidebarBrand() {
  const { state, isMobile, toggleSidebar } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  return (
    <SidebarHeader className="ds-sidebar-brand-header">
      <div className="ds-sidebar-brand" data-collapsed={collapsed}>
        {collapsed ? (
          <button
            type="button"
            className="ds-sidebar-brand__expand"
            onClick={toggleSidebar}
            aria-label={`사이드바 펼치기 (${SHORTCUT})`}
            title={`사이드바 펼치기 (${SHORTCUT})`}
          >
            <img className="ds-sidebar-brand__icon" src={appIcon} width={32} height={32} alt="" />
            <PanelLeftOpenIcon className="ds-sidebar-brand__expand-icon" aria-hidden />
          </button>
        ) : (
          <>
            <img className="ds-sidebar-brand__icon" src={appIcon} width={32} height={32} alt="GH 어드민" />
            <span className="ds-sidebar-brand__name" aria-hidden>
              GH 어드민
            </span>
            {!isMobile && (
              <button
                type="button"
                className="ds-sidebar-brand__toggle"
                onClick={toggleSidebar}
                aria-label={`사이드바 접기 (${SHORTCUT})`}
                title={`사이드바 접기 (${SHORTCUT})`}
              >
                <PanelLeftCloseIcon aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
    </SidebarHeader>
  );
}
