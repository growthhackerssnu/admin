import { useLocation } from "react-router-dom";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import type { Me } from "../lib/api";

// hr 내부 화면(디렉토리 ↔ 내 수정 요청)을 오가는 작은 탭. dh·hr·admin을
// 오가는 공유 SidePane(@dhbot/ui-shell)과는 완전히 별개다 — 그 컴포넌트는
// "역할별로 갈 수 있는 앱 목록"만 알아야 하는 단순한 것으로 유지하고, hr
// 안에서의 화면 전환은 src/hr 코드로만 처리한다(ARCHITECTURE.md
// §12.1, 2026-09-28 결정 — 공유 패키지를 안 건드리므로 dh·portal 재빌드
// 없이 src/hr 안에서만 끝나는 변경).
const DIRECTORY_ITEM = { to: "/hr/directory", label: "디렉토리" };
const MY_REQUESTS_ITEM = { to: "/hr/requests", label: "내 수정 요청" };

// total: 디렉토리 탭 옆에 작은 회색 숫자로 보여줄 전체 인원.
export function HrNav({ me, total }: { me: Pick<Me, "role" | "canReview">; total?: number }) {
  const { pathname } = useLocation();
  // admin은 CLI로 바로 만들어져 가입(claim) 절차를 거치지 않는 게 보통이라
  // 본인 프로필 자체가 없고, "내 수정 요청"이 항상 비어있는 화면이 된다 —
  // 그래서 admin에게는 이 탭을 아예 숨긴다(2026-09-28 결정, 사용자 확인).
  // 승인 큐 탭은 없앴다(2026-12-06) — 프로필 변경 승인은 PR > 페이지 변경 승인(/pr/publish?tab=profiles)에서 한다.
  const items = [
    DIRECTORY_ITEM,
    ...(me.role === "admin" && pathname !== MY_REQUESTS_ITEM.to ? [] : [MY_REQUESTS_ITEM]),
  ];
  return (
    <TabBar indicator="hr" label="그핵드인 메뉴">
      {items.map((item) => (
        <TabBarItem key={item.to} to={item.to} active={pathname === item.to}>
          {item.label}
          {item === DIRECTORY_ITEM && total !== undefined && <span className="ds-tab-bar__total">{total}</span>}
        </TabBarItem>
      ))}
    </TabBar>
  );
}
