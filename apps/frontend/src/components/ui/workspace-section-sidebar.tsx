import type { ReactNode } from "react";
import type { AppKey } from "@dhbot/ui-shell";
import { AppSidebar } from "./app-sidebar";
import { useAppRole } from "./app-shell";
import { useSidebar } from "./sidebar";
import { WorkspaceIconButton } from "./workspace-icon-button";
import "./workspace-section-sidebar.css";

/**
 * 대협봇(신규 기업 발굴·재수주·기업 관리) 화면의 내비게이션. 다른 화면과 같은 팀별 사이드바(AppSidebar)를 쓰고,
 * 세 화면은 사이드바의 대외협력 묶음에 각자 항목으로 있다. 셋은 한 화면(/dh?view=…) 안에서 바뀌므로
 * 링크 대신 onChange로 옮긴다 — 저장 안 한 내용이 있으면 화면이 확인하고 막을 수 있게.
 */
export function WorkspaceSectionSidebar<T extends string>({
  current,
  views,
  onChange,
  footer,
}: {
  current: AppKey;
  /** 사이드바 항목 → 이 화면 안의 보기 값 */
  views: Partial<Record<AppKey, T>>;
  onChange: (value: T) => void | boolean | Promise<void | boolean>;
  footer?: ReactNode;
}) {
  const role = useAppRole();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <div className="ds-section-navigation">
      <AppSidebar
        role={role}
        current={current}
        footer={footer}
        onAppClick={(app) => {
          const view = views[app];
          if (view === undefined) return;
          void Promise.resolve(onChange(view)).then((moved) => {
            if (moved !== false && isMobile) setOpenMobile(false);
          });
          return false;
        }}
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
