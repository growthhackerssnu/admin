import { FolderX, Settings } from "lucide-react";
import { Link } from "react-router-dom";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { WorkspaceSectionSidebar } from "@/components/ui/workspace-section-sidebar";
import type { AppKey } from "@dhbot/ui-shell";
import type { HistoryTab } from "./historyNavigation";

// 대협봇 보기 → 사이드바 항목(신규 기업 발굴 / 재수주 / 기업 관리)
const APP_OF: Record<HistoryTab, AppKey> = {
  review: "dh",
  "collaboration-history": "dhRewin",
  "contact-history": "dhCompanies",
};

export function DhWorkspaceNavigation({
  value,
  onChange,
  canManageOps = false,
}: {
  value: HistoryTab;
  onChange: (value: HistoryTab) => void | boolean | Promise<void | boolean>;
  canManageOps?: boolean;
}) {
  return (
    <WorkspaceSectionSidebar
      current={APP_OF[value]}
      views={{ dh: "review", dhRewin: "collaboration-history", dhCompanies: "contact-history" }}
      onChange={onChange}
      footer={
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <Link to="/dh?view=auto-excluded">
                <FolderX />
                <span>자동 제외된 기업</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {canManageOps && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild>
                <Link to={{ search: "?view=settings" }}>
                  <Settings />
                  <span>설정</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      }
    />
  );
}
