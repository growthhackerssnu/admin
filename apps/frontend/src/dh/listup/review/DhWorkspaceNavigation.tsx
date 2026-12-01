import { WorkspaceSectionSidebar } from "@/components/ui/workspace-section-sidebar";
import type { AppKey } from "@dhbot/ui-shell";
import type { HistoryTab } from "./historyNavigation";

// 대협봇 보기 → 사이드바 항목(신규 기업 발굴 / 수주 관리). 기업 관리는 수주 관리의 "기업" 탭으로 합쳤고,
// 재수주 보기도 그 안의 필터다. 수주 관리 항목은 링크 그대로 오늘 할 일(/dh?view=sales)로 간다.
// 자동 제외된 기업·대협 설정도 사이드바 대외협력 묶음의 항목이다(링크로 옮긴다).
const APP_OF: Record<HistoryTab, AppKey> = {
  review: "dh",
  "collaboration-history": "dhSales",
  "contact-history": "dhSales",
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
      views={{ dh: "review" }}
      onChange={onChange}
    />
  );
}
