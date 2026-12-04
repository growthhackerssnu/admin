import { useLocation } from "react-router-dom";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";

// 관리자 영역 안에서 회원 관리·비용을 오가는 탭.
// 그핵드인의 HrNav와 같은 상호작용·레이아웃을 사용하되, 메뉴의 소유권은
// portal에 둬서 HR 화면과 관리자 화면의 관심사를 섞지 않는다.
const ITEMS = [
  { to: "/admin/members", label: "회원 관리" },
  { to: "/admin/costs", label: "비용" },
];

export function AdminNav() {
  const { pathname } = useLocation();
  return (
    <TabBar indicator="admin" label="관리자 메뉴">
      {ITEMS.map((item) => (
        <TabBarItem key={item.to} to={item.to} active={pathname === item.to}>
          {item.label}
        </TabBarItem>
      ))}
    </TabBar>
  );
}
