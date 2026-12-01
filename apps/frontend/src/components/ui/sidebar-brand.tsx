import appIcon from "@/design-system/assets/brand/GH_APP_ICON.png";
import { SidebarHeader, useSidebar } from "./sidebar";
import "./sidebar-brand.css";

// 관리자 사이드바 머리: GH 앱 아이콘(파비콘과 같은 그림) + "GH 어드민". 접히면 아이콘만.
export function SidebarBrand() {
  const { state, isMobile } = useSidebar();
  const collapsed = !isMobile && state === "collapsed";
  return <SidebarHeader className="ds-sidebar-brand-header">
    <div className="ds-sidebar-brand" data-collapsed={collapsed}>
      <img className="ds-sidebar-brand__icon" src={appIcon} width={32} height={32} alt="GH 어드민" />
      {!collapsed && <span className="ds-sidebar-brand__name" aria-hidden>GH 어드민</span>}
    </div>
  </SidebarHeader>;
}
