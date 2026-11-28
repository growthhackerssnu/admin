import {
  Archive,
  Building2,
  ClipboardCheck,
  CalendarCheck,
  FolderKanban,
  Globe,
  Handshake,
  PencilLine,
  PiggyBank,
  Receipt,
  ScrollText,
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
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
} from "./sidebar";
import type { ReactNode } from "react";
import { ViewAsMenu } from "./view-as";
import { SidebarAccount } from "./sidebar-account";
import { SidebarBrand } from "./sidebar-brand";
import { BrandLogo } from "./brand-logo";
import { useNotifications } from "./use-notifications";

const icons: Record<AppKey, typeof Wallet> = {
  admin: ShieldCheck,
  dh: Handshake,
  dhCompanies: Building2,
  hr: UsersRound,
  quest: ScrollText,
  projects: FolderKanban,
  nut: Wallet,
  nutBudget: PiggyBank,
  nutTax: Receipt,
  attendance: CalendarCheck,
  site: PencilLine,
  siteView: Globe,
  approvals: ClipboardCheck,
  slack: Archive,
};

export function AppNavigationLinks({
  role,
  current,
  onNavigate,
  iconOnly = false,
  slackBackup = false,
  apps,
  onAppClick,
}: {
  role: Role;
  current: AppKey;
  onNavigate?: () => void;
  iconOnly?: boolean;
  slackBackup?: boolean;
  /** 이 화면들만 그린다(묶음 하나). 없으면 갈 수 있는 화면 전부. */
  apps?: readonly AppKey[];
  /** 링크 대신 화면이 직접 옮겨 가게 할 때(대협봇: 저장 안 한 내용 확인). false를 돌려주면 링크를 따라가지 않는다. */
  onAppClick?: (app: AppKey) => boolean | void;
}) {
  const inRouter = useInRouterContext();
  const notifications = useNotifications();
  return (
    <SidebarMenu>
      {(apps ?? reachableApps(role, { slackBackup })).map((app) => {
        const Icon = icons[app];
        // 이 화면에서 처리할 일(청구서·승인 요청·배정된 기업). 펼치면 숫자, 아이콘만 보일 땐 점.
        const count = notifications[app] ?? 0;
        const label = count ? `${APP_LABEL[app]}, 처리할 일 ${count}건` : APP_LABEL[app];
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
                  aria-label={label}
                  aria-current={current === app ? "page" : undefined}
                  onClick={(event) => {
                    if (onAppClick?.(app) === false) event.preventDefault();
                    else onNavigate?.();
                  }}
                >
                  {content}
                </Link>
              ) : (
                <a
                  href={APP_PATH[app]}
                  aria-label={label}
                  onClick={onNavigate}
                >
                  {content}
                </a>
              )}
            </SidebarMenuButton>
            {count > 0 && (
              <>
                {!iconOnly && (
                  <SidebarMenuBadge className="dw-sidebar-badge" aria-hidden>
                    {count > 99 ? "99+" : count}
                  </SidebarMenuBadge>
                )}
                <span
                  className={`dw-sidebar-dot${iconOnly ? " dw-sidebar-dot--always" : ""}`}
                  aria-hidden
                />
              </>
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
  onAppClick,
  footer,
}: {
  role?: Role;
  current: AppKey;
  canManageOps?: boolean;
  appearance?: "full" | "rail";
  onAppClick?: (app: AppKey) => boolean | void;
  /** 지금 앱 전용 링크(대협봇의 자동 제외된 기업·설정). 사이드바 아래쪽에 붙는다. */
  footer?: ReactNode;
  /** 19기 이후 알럼나이면 true — 그핵드인과 슬랙 백업 두 곳이라 패널이 보인다. */
  slackBackup?: boolean;
}) {
  const inRouter = useInRouterContext();
  // 갈 화면이 하나뿐인 알럼나이도 사이드바를 그린다 — 계정·테마·로그아웃이 모든 화면에서 같은 자리에 있게.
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
            onAppClick={onAppClick}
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
      {/* 앱 전용 링크 → (진짜 admin만) 다른 권한으로 보기 → 테마·계정·로그아웃.
          다른 권한으로 보는 중이면 role이 이미 바뀌어 있고, 화면 아래 막대로 돌아간다. */}
      {appearance !== "rail" && (
        <SidebarFooter>
          {footer}
          {role === "admin" && <ViewAsMenu />}
          <SidebarAccount role={role} />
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
