import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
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
// 앱 화면 전체가 같이 쓰는 틀(ShellHost, HrLayout). 화면 안의 AppShell은 내용만 그리고 사이드바에 필요한 값(role·current)만 여기에 알린다.
// 그래서 앱 사이(예: NUT → 수주 관리)를 옮겨도 사이드바·틀이 그대로 남고 본문만 바뀐다.
type ShellState = { role: Role; current: AppKey };
const ShellHostContext = createContext<((next: ShellState) => void) | null>(null);

export function ShellHost({ children }: { children: ReactNode }) {
  const [shell, setShell] = useState<ShellState | null>(null);
  const report = useCallback(
    (next: ShellState) => setShell((prev) => (prev && prev.role === next.role && prev.current === next.current ? prev : next)),
    [],
  );
  return (
    <ShellHostContext.Provider value={report}>
      <InsideShell.Provider value>
        <SidebarProvider className="ds-workspace app-shell-layout">
          {/* 처음 화면이 알리기 전(로딩·권한 안내)에는 사이드바 없이. 한 번 그린 뒤로는 다음 화면이 알릴 때까지 그대로 둔다. */}
          {shell && <AppSidebar role={shell.role} current={shell.current} />}
          <div className="app-shell-content">
            <ShellToolbar />
            {children}
          </div>
        </SidebarProvider>
      </InsideShell.Provider>
    </ShellHostContext.Provider>
  );
}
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
  const report = useContext(ShellHostContext);
  // 그리기 전에 알려서(레이아웃 이펙트) 사이드바가 같은 프레임에 바뀐다.
  useLayoutEffect(() => {
    report?.({ role, current });
  }, [report, role, current]);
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
