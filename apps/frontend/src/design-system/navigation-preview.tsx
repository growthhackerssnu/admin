import { useState } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ShellToolbar } from "@/components/ui/app-shell";
import {
  WorkspaceSectionSidebar,
} from "@/components/ui/workspace-section-sidebar";
import {
  historyTabs,
  type HistoryTab,
} from "@/dh/listup/review/historyNavigation";
import "./workspace.css";
import "./navigation-preview.css";

export function NavigationPreview() {
  const [view, setView] = useState<HistoryTab>("review");
  return (
    <section id="workspace-navigation">
      <p className="ds-overline">Navigation / B</p>
      <h2 className="ds-headline-5">전역 메뉴와 내부 메뉴</h2>
      <p className="ds-body-2 ds-muted">
        모든 화면의 맨 위 줄(ShellToolbar)은 같은 자리에 접기 버튼을 둡니다. 작업
        화면은 이 줄에 제목을 함께 넣습니다.
      </p>
      <SidebarProvider
        defaultOpen
        className="ds-workspace dw-section-workspace ds-navigation-demo"
      >
        <WorkspaceSectionSidebar
          current={view === "review" ? "dh" : "dhCompanies"}
          views={{ dh: "review", dhCompanies: "contact-history" }}
          onChange={(next: HistoryTab) => setView(next)}
        />
        <SidebarInset>
          <ShellToolbar>
            <h1 className="ds-section-page-title">
              {historyTabs.find((item) => item.value === view)?.label}
            </h1>
          </ShellToolbar>
          <div className="ds-navigation-demo-content">
            <h2>모닝루프</h2>
            <p>팀의 반복 업무를 정리하고 자동화하는 B2B 협업 서비스</p>
            <span>제목 16px · 섹션 제목과 본문 14px · 보조 정보 12px</span>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </section>
  );
}
