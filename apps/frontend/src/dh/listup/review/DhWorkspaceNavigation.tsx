import { WorkspaceSectionSidebar } from "@/components/ui/workspace-section-sidebar";
import type { AppKey } from "@dhbot/ui-shell";
import type { HistoryTab } from "./historyNavigation";

// 대협봇 보기 → 사이드바 항목(신규 기업 발굴 / 기업 관리). 재수주 보기도 기업 관리 안의 필터다.
// 자동 제외된 기업·대협 설정도 사이드바 대외협력 묶음의 항목이다(링크로 옮긴다).
const APP_OF: Record<HistoryTab, AppKey> = {
  review: "dh",
  "collaboration-history": "dhCompanies",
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
      views={{ dh: "review", dhCompanies: "contact-history" }}
      onChange={onChange}
    />
  );
}
