import { Outlet } from "react-router-dom";
import { AppShell } from "@/components/ui/app-shell";

// 관리자 탭 셋(회원 관리·API 키·비용)이 같이 쓰는 틀. 탭을 옮겨도 사이드바가 다시 그려지지 않고 본문만 바뀐다
// (각 화면 안의 AppShell은 바깥 틀이 있으면 내용만 그린다).
export default function AdminLayout() {
  return (
    <AppShell role="admin" current="admin">
      <Outlet />
    </AppShell>
  );
}
