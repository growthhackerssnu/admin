import {
  Archive,
  CalendarCheck,
  FolderKanban,
  Globe,
  Handshake,
  PencilLine,
  Settings,
  ShieldCheck,
  UsersRound,
  Wallet,
} from "lucide-react";
import { Link, useInRouterContext } from "react-router-dom";
import {
  APP_LABEL,
  APP_PATH,
  reachableApps,
  reachableGroups,
  type AppKey,
  type Role,
} from "@dhbot/ui-shell";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "./sidebar";
import type { ReactNode } from "react";
import { ViewAsMenu } from "./view-as";
import { SidebarBrand } from "./sidebar-brand";
import { BrandLogo } from "./brand-logo";

const icons = {
  admin: ShieldCheck,
  dh: Handshake,
  hr: UsersRound,
  projects: FolderKanban,
  nut: Wallet,
  attendance: CalendarCheck,
  site: PencilLine,
  siteView: Globe,
  slack: Archive,
};
/** 지금 앱의 하위 메뉴(대협봇의 신규 발굴·과거 컨택·재수주 등). 사이드바에서 그 앱 항목 아래에 붙는다. */
export type AppSection = {
  items: readonly { value: string; label: string }[];
  value: string;
  onSelect: (value: string) => void;
};

export function AppNavigationLinks({
  role,
  current,
  onNavigate,
  iconOnly = false,
  slackBackup = false,
  apps,
  section,
}: {
  role: Role;
  current: AppKey;
  onNavigate?: () => void;
  iconOnly?: boolean;
  slackBackup?: boolean;
  /** 이 화면들만 그린다(묶음 하나). 없으면 갈 수 있는 화면 전부. */
  apps?: readonly AppKey[];
  section?: AppSection;
}) {
  const inRouter = useInRouterContext();
  return (
    <SidebarMenu>
      {(apps ?? reachableApps(role, { slackBackup })).map((app) => {
        const Icon = icons[app];
        const content = (
          <>
            <Icon />
            <span>{APP_LABEL[app]}</span>
          </>
        );
        return (
          <SidebarMenuItem key={app}>
            <SidebarMenuButton
              asChild
              isActive={current === app}
              tooltip={
                iconOnly
                  ? { children: APP_LABEL[app], hidden: false }
                  : APP_LABEL[app]
              }
            >
              {inRouter ? (
                <Link
                  to={APP_PATH[app]}
                  aria-label={APP_LABEL[app]}
                  aria-current={current === app ? "page" : undefined}
                  onClick={onNavigate}
                >
                  {content}
                </Link>
              ) : (
                <a
                  href={APP_PATH[app]}
                  aria-label={APP_LABEL[app]}
                  onClick={onNavigate}
                >
                  {content}
                </a>
              )}
            </SidebarMenuButton>
            {section && app === current && !iconOnly && (
              <SidebarMenuSub>
                {section.items.map((item) => (
                  <SidebarMenuSubItem key={item.value}>
                    <SidebarMenuSubButton
                      asChild
                      isActive={section.value === item.value}
                    >
                      <button
                        type="button"
                        aria-current={section.value === item.value ? "page" : undefined}
                        onClick={() => {
                          section.onSelect(item.value);
                          onNavigate?.();
                        }}
                      >
                        <span>{item.label}</span>
                      </button>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            )}
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}
/** 갈 수 있는 화면을 팀(관리자·NUT·대외협력·HR·PR·슬랙 백업)별 묶음으로 그린다. */
export function AppNavigationGroups(
  props: Omit<Parameters<typeof AppNavigationLinks>[0], "apps">,
) {
  return reachableGroups(props.role, { slackBackup: props.slackBackup }).map(
    (group) => (
      <SidebarGroup key={group.key}>
        {!(group.apps.length === 1 && APP_LABEL[group.apps[0]!] === group.label) && (
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
        )}
        <SidebarGroupContent>
          <AppNavigationLinks {...props} apps={group.apps} />
        </SidebarGroupContent>
      </SidebarGroup>
    ),
  );
}

export function AppSidebar({
  role = "acting",
  current,
  canManageOps = false,
  appearance = "full",
  slackBackup = false,
  section,
  footer,
}: {
  role?: Role;
  current: AppKey;
  canManageOps?: boolean;
  appearance?: "full" | "rail";
  section?: AppSection;
  /** 지금 앱 전용 링크(대협봇의 자동 제외된 기업·설정). 사이드바 아래쪽에 붙는다. */
  footer?: ReactNode;
  /** 19기 이후 알럼나이면 true — 그핵드인과 슬랙 백업 두 곳이라 패널이 보인다. */
  slackBackup?: boolean;
}) {
  const inRouter = useInRouterContext();
  const apps = reachableApps(role, { slackBackup });
  if (apps.length < 2) return null;
  const content = (
    <>
      {appearance === "rail" ? (
        <SidebarHeader className="ds-app-rail-brand">
          <BrandLogo variant="signature-blue" width={32} />
          <BrandLogo variant="inline-blue" width={160} decorative />
        </SidebarHeader>
      ) : (
        <SidebarBrand />
      )}
      <SidebarContent>
        {appearance === "rail" ? (
          <SidebarGroup>
            <SidebarGroupLabel>워크스페이스</SidebarGroupLabel>
            <SidebarGroupContent>
              <AppNavigationLinks
                role={role}
                current={current}
                slackBackup={slackBackup}
                iconOnly
              />
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <AppNavigationGroups
            role={role}
            current={current}
            slackBackup={slackBackup}
            section={section}
          />
        )}
        {canManageOps && (
          <SidebarGroup>
            <SidebarGroupLabel>대외협력 운영</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild tooltip="설정">
                    {inRouter ? (
                      <Link to="/dh?view=settings">
                        <Settings />
                        <span>설정</span>
                      </Link>
                    ) : (
                      <a href="/dh?view=settings">
                        <Settings />
                        <span>설정</span>
                      </a>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      {/* 진짜 admin일 때만(다른 권한으로 보는 중이면 role이 이미 바뀌어 있고, 아래 막대로 돌아간다). */}
      {(footer || (role === "admin" && appearance !== "rail")) && (
        <SidebarFooter>
          {footer}
          {role === "admin" && appearance !== "rail" && <ViewAsMenu />}
        </SidebarFooter>
      )}
    </>
  );
  return (
    <Sidebar
      collapsible={appearance === "rail" ? "none" : "icon"}
      expandOnHover={appearance !== "rail"}
      aria-label="워크스페이스 탐색"
      className={`dw-sidebar${appearance === "rail" ? " ds-app-rail" : ""}`}
    >
      {appearance === "rail" ? (
        <div className="ds-app-rail-content">{content}</div>
      ) : (
        content
      )}
    </Sidebar>
  );
}
