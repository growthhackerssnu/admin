import type { ReactNode } from "react";
import { AppSidebar } from "./app-sidebar";
import { useAppRole } from "./app-shell";
import { useSidebar } from "./sidebar";
import { WorkspaceIconButton } from "./workspace-icon-button";
import "./workspace-section-sidebar.css";

/**
 * 하위 메뉴가 있는 앱(대협봇) 화면의 내비게이션. 다른 화면과 같은 팀별 사이드바(AppSidebar) 하나를 쓰고,
 * 이 앱의 하위 메뉴는 사이드바의 그 앱 항목 아래에 붙는다. 접기 버튼은 화면 왼쪽 위에 고정한다.
 */
export function WorkspaceSectionSidebar<T extends string>({
  value,
  items,
  onChange,
  footer,
}: {
  title?: string;
  showTitle?: boolean;
  value: T;
  items: readonly { value: T; label: string }[];
  onChange: (value: T) => void | boolean | Promise<void | boolean>;
  footer?: ReactNode;
}) {
  const role = useAppRole();
  const { isMobile, setOpenMobile } = useSidebar();
  const choose = async (next: string) => {
    if ((await onChange(next as T)) !== false && isMobile) setOpenMobile(false);
  };
  return (
    <div className="ds-section-navigation">
      <AppSidebar
        role={role}
        current="dh"
        section={{ items, value, onSelect: (next) => void choose(next) }}
        footer={footer}
      />
      <WorkspaceSectionToggle className="ds-section-menu-toggle" />
    </div>
  );
}

export function WorkspaceSectionToggle({ className }: { className?: string }) {
  const { toggleSidebar, state, isMobile, openMobile } = useSidebar();
  const open = isMobile ? openMobile : state === "expanded";
  return (
    <WorkspaceIconButton
      icon={open ? "leftClose" : "leftOpen"}
      className={className}
      label="메뉴 열기 또는 닫기"
      aria-expanded={open}
      onClick={toggleSidebar}
    />
  );
}
