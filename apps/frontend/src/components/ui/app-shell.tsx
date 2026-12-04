import {
  createContext,
  useContext,
  type ReactNode,
} from "react";
import type { AppKey, Role } from "@dhbot/ui-shell";
import { AppSidebar } from "./app-sidebar";
import { SidebarProvider, useSidebar } from "./sidebar";
import { WorkspaceIconButton } from "./workspace-icon-button";
import "@/design-system/layout.css";

export const AppRoleContext = createContext<Role>("acting");
// 이미 바깥에서 AppShell이 그려져 있으면(탭끼리 오가는 화면 묶음: 수주 관리·관리자) 안쪽 AppShell은 내용만 그린다.
// 그러면 탭을 옮겨도 사이드바·틀이 그대로 남고 본문만 바뀐다(지원자 검토 탭처럼 깜빡이지 않게).
const InsideShell = createContext(false);
export function useAppRole() {
  return useContext(AppRoleContext);
}
/**
 * 모든 앱 화면 맨 위 줄. 휴대폰에서는 사이드바 여는 버튼(햄버거)을 화면마다 이 한 곳에서 같은 자리에 그린다.
 * 대협봇처럼 화면 전체를 쓰는 작업 화면은 children으로 제목·상태를 이 줄 안에 넣어 머리를 한 줄로 줄인다.
 */
export function ShellToolbar({ children }: { children?: ReactNode }) {
  const { toggleSidebar, isMobile } = useSidebar();
  // 데스크톱은 사이드바 머리의 접기 버튼을 쓴다. 휴대폰은 사이드바가 숨어 있으니 여기서 연다.
  if (!isMobile && !children) return null;
  return (
    <header className="app-shell-toolbar">
      {isMobile && (
        <WorkspaceIconButton
          icon="menu"
          label="주 메뉴 열기"
          onClick={toggleSidebar}
        />
      )}
      {children}
    </header>
  );
}
export function AppShell({
  role,
  current,
  children,
}: {
  role: Role;
  current: AppKey;
  children: ReactNode;
}) {
  const nested = useContext(InsideShell);
  if (nested) return <>{children}</>;
  return (
    <InsideShell.Provider value>
    <SidebarProvider className="ds-workspace app-shell-layout">
      <AppSidebar role={role} current={current} />
      <div className="app-shell-content">
        <ShellToolbar />
        {children}
      </div>
    </SidebarProvider>
    </InsideShell.Provider>
  );
}
