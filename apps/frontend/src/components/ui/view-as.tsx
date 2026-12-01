import { Dropdown } from "antd";
import { Eye } from "lucide-react";
import { getViewAs, setViewAs, VIEW_AS_OPTIONS, viewAsLabel } from "@/lib/viewAs";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "./sidebar";
import "./view-as.css";

const menu = {
  items: VIEW_AS_OPTIONS.map((option) => ({
    key: option.value,
    label: (
      <span className="view-as-option">
        <strong>{option.label}</strong>
        <small>{option.hint}</small>
      </span>
    ),
  })),
  onClick: ({ key }: { key: string }) => setViewAs(key),
};

/** admin 사이드바 맨 아래: 다른 권한으로 보기를 시작한다. */
export function ViewAsMenu() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Dropdown menu={menu} trigger={["click"]} placement="topLeft">
          <SidebarMenuButton tooltip="다른 권한으로 보기">
            <Eye />
            <span>다른 권한으로 보기</span>
          </SidebarMenuButton>
        </Dropdown>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** 다른 권한으로 보는 중이면 화면 아래에 늘 떠서, 바꾸거나 끝낼 수 있게 한다. */
export function ViewAsBar() {
  const current = getViewAs();
  if (!current) return null;
  return (
    <div className="view-as-bar" role="status">
      <Eye size={16} aria-hidden />
      <span>
        <strong>{viewAsLabel(current)}</strong> 권한으로 보는 중 — 저장하면 실제 데이터가 바뀝니다
      </span>
      <Dropdown menu={{ ...menu, selectedKeys: [current] }} trigger={["click"]} placement="top">
        <button type="button">바꾸기</button>
      </Dropdown>
      <button type="button" onClick={() => setViewAs(null)}>
        admin으로 돌아가기
      </button>
    </div>
  );
}
