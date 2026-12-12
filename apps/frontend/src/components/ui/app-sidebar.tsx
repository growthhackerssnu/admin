import {
  Archive,
  UserRound,
  Eye,
  FolderX,
  ClipboardCheck,
  CalendarCheck,
  FolderKanban,
  Globe,
  Handshake,
  ListChecks,
  PencilLine,
  PiggyBank,
  Receipt,
  ScrollText,
  Settings,
  ShieldCheck,
  UsersRound,
  Wallet,
  ChevronDown,
} from "lucide-react";
import { Link, useInRouterContext, useNavigate } from "react-router-dom";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import {
  APP_LABEL,
  APP_PATH,
  isExternalPath,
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
  SidebarRail,
} from "./sidebar";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { SidebarAccount, useAccount } from "./sidebar-account";
import { SidebarBrand } from "./sidebar-brand";
import { BrandLogo } from "./brand-logo";
import appIcon from "@/design-system/assets/brand/GH_APP_ICON.png";
import { useNotifications } from "./use-notifications";
import { useNavAccess } from "./use-nav-access";

const icons: Record<AppKey, typeof Wallet> = {
  mypage: UserRound,
  admin: ShieldCheck,
  dh: Handshake,
  dhSales: ListChecks,
  dhExcluded: FolderX,
  dhSettings: Settings,
  hr: UsersRound,
  quest: ScrollText,
  recruit: ClipboardCheck,
  projects: FolderKanban,
  nut: Wallet,
  nutBudget: PiggyBank,
  nutTax: Receipt,
  attendance: CalendarCheck,
  site: PencilLine,
  siteView: Globe,
  sitePublish: Eye,
  approvals: ClipboardCheck,
  slack: Archive,
};

// 누른 메뉴: 화면이 다 불러와지기 전에 사이드바 표시부터 옮긴다(화면이 늦게 열려도 표시는 바로 미끄러진다).
// 사이드바 묶음마다 AppNavigationLinks가 따로라서 모듈에 하나만 둔다. 화면이 바뀌면(current) 지운다.
let pendingApp: AppKey | null = null;
const pendingListeners = new Set<() => void>();
const setPendingApp = (app: AppKey | null) => {
  pendingApp = app;
  pendingListeners.forEach((listener) => listener());
  // 이동이 막히면(저장 안 한 내용 확인에서 취소 등) 화면이 안 바뀌니 잠시 뒤 원래대로.
  if (app) setTimeout(() => pendingApp === app && setPendingApp(null), 10_000);
};
function usePendingApp(current: AppKey) {
  const pending = useSyncExternalStore(
    (listener) => (pendingListeners.add(listener), () => pendingListeners.delete(listener)),
    () => pendingApp,
    () => null,
  );
  useEffect(() => {
    if (pendingApp) setPendingApp(null);
  }, [current]);
  return pending ?? current;
}

export function AppNavigationLinks({
  role,
  current,
  onNavigate,
  iconOnly = false,
  slackBackup = false,
  opsRoles = [],
  apps,
  onAppClick,
}: {
  role: Role;
  current: AppKey;
  onNavigate?: () => void;
  iconOnly?: boolean;
  slackBackup?: boolean;
  opsRoles?: readonly string[];
  /** 이 화면들만 그린다(묶음 하나). 없으면 갈 수 있는 화면 전부. */
  apps?: readonly AppKey[];
  /** 링크 대신 화면이 직접 옮겨 가게 할 때(대협봇: 저장 안 한 내용 확인). false를 돌려주면 링크를 따라가지 않는다. */
  onAppClick?: (app: AppKey) => boolean | void;
}) {
  const inRouter = useInRouterContext();
  const notifications = useNotifications();
  // 마이페이지 항목은 사람 아이콘 대신 내 프로필 사진(있으면).
  const account = useAccount();
  const shown = usePendingApp(current);
  return (
    <SidebarMenu>
      {(apps ?? reachableApps(role, { slackBackup, opsRoles })).map((app) => {
        const Icon = icons[app];
        // 이 화면에서 처리할 일(청구서·승인 요청·배정된 기업). 펼치면 숫자, 아이콘만 보일 땐 점.
        const count = notifications[app] ?? 0;
        const label = count ? `${APP_LABEL[app]}, 처리할 일 ${count}건` : APP_LABEL[app];
        const content = (
          <>
            {app === "mypage" && account?.photo ? (
              <img className="ds-nav-avatar" src={account.photo} alt="" aria-hidden />
            ) : (
              <Icon />
            )}
            <span>{APP_LABEL[app]}</span>
          </>
        );
        return (
          <SidebarMenuItem key={app}>
            <SidebarMenuButton
              asChild
              isActive={shown === app}
              tooltip={
                iconOnly
                  ? { children: APP_LABEL[app], hidden: false }
                  : APP_LABEL[app]
              }
            >
              {isExternalPath(APP_PATH[app]) ? (
                <a href={APP_PATH[app]} target="_blank" rel="noopener noreferrer" aria-label={label} onClick={onNavigate}>
                  {content}
                </a>
              ) : inRouter ? (
                <Link
                  to={APP_PATH[app]}
                  aria-label={label}
                  aria-current={current === app ? "page" : undefined}
                  onClick={(event) => {
                    if (onAppClick?.(app) === false) event.preventDefault();
                    else {
                      if (app !== current) setPendingApp(app);
                      onNavigate?.();
                    }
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
  const [closed, setClosed] = useState<string[]>(readClosedGroups);
  const notifications = useNotifications();
  const toggle = (key: string) =>
    setClosed((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // 저장 못 하면 이번 화면에서만 접힌다.
      }
      return next;
    });
  return reachableGroups(props.role, { slackBackup: props.slackBackup, opsRoles: props.opsRoles }).map(
    (group) => {
      const titled = !(group.apps.length === 1 && APP_LABEL[group.apps[0]!] === group.label);
      // 아이콘만 보일 땐 접지 않는다(묶음 이름이 안 보이니 펼 방법이 없다).
      const isClosed = titled && !props.iconOnly && closed.includes(group.key);
      const pending = isClosed ? group.apps.reduce((sum, app) => sum + (notifications[app] ?? 0), 0) : 0;
      return (
        <SidebarGroup key={group.key}>
          {titled && (
            <SidebarGroupLabel asChild>
              <button
                type="button"
                className="dw-sidebar-group-toggle"
                aria-expanded={!isClosed}
                onClick={() => toggle(group.key)}
              >
                <span>{group.label}</span>
                <ChevronDown className="dw-sidebar-group-chevron" aria-hidden />
                {pending > 0 && <span className="dw-sidebar-group-count">{pending > 99 ? "99+" : pending}</span>}
              </button>
            </SidebarGroupLabel>
          )}
          {!isClosed && (
            <SidebarGroupContent>
              <AppNavigationLinks {...props} apps={group.apps} />
            </SidebarGroupContent>
          )}
        </SidebarGroup>
      );
    },
  );
}

// 접은 묶음(NUT·DH…)은 이 브라우저에만 기억한다.
const CLOSED_GROUPS_KEY = "admin:nav-closed-groups";
function readClosedGroups(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(CLOSED_GROUPS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

// 고른 메뉴의 배경이 다음 메뉴로 미끄러져 간다(탭 밑줄과 같은 곡선). 사이드바는 화면을 옮겨도 그대로 남으므로(ShellHost)
// data-active가 바뀌는 것만 보고 옮긴다. 메뉴 칸 자체의 고른 배경은 .ds-side-slide가 끈다(layout.css).
function useSideIndicator() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const box = anchor?.parentElement;
    if (!box) return;
    box.classList.add("ds-side-slide");
    const bar = document.createElement("span");
    bar.className = "ds-side-indicator";
    bar.setAttribute("aria-hidden", "true");
    box.prepend(bar);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let shown = false;
    const place = (animate: boolean) => {
      const active = box.querySelector<HTMLElement>('[data-slot="sidebar-menu-button"][data-active="true"]');
      if (!active) return void (bar.style.opacity = "0");
      const a = active.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      bar.style.transition = animate && shown && !reduce ? "" : "none";
      bar.style.opacity = "1";
      bar.style.width = `${a.width}px`;
      bar.style.height = `${a.height}px`;
      bar.style.transform = `translate(${a.left - b.left + box.scrollLeft}px, ${a.top - b.top + box.scrollTop}px)`;
      shown = true;
    };
    place(false);
    const mo = new MutationObserver(() => place(true));
    mo.observe(box, { subtree: true, attributes: true, attributeFilter: ["data-active"], childList: true });
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    return () => {
      mo.disconnect();
      ro.disconnect();
      bar.remove();
      box.classList.remove("ds-side-slide");
    };
  }, [anchor]);
  return setAnchor;
}

/** ⌘K(윈도우는 Ctrl+K): 갈 수 있는 화면을 이름으로 찾아 옮겨 간다. 사이드바와 같은 묶음·같은 권한. */
function CommandPalette(props: { role: Role; slackBackup: boolean; opsRoles: readonly string[] }) {
  return useInRouterContext() ? <RouterPalette {...props} /> : <Palette {...props} go={(path) => window.location.assign(path)} />;
}
function RouterPalette(props: { role: Role; slackBackup: boolean; opsRoles: readonly string[] }) {
  const navigate = useNavigate();
  return <Palette {...props} go={navigate} />;
}
function Palette({ role, slackBackup, opsRoles, go }: { role: Role; slackBackup: boolean; opsRoles: readonly string[]; go: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.isComposing) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const pick = (app: AppKey) => {
    setOpen(false);
    const path = APP_PATH[app];
    if (isExternalPath(path)) return void window.open(path, "_blank", "noopener,noreferrer");
    setPendingApp(app);
    go(path);
  };
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="화면 찾기" description="이름으로 화면을 찾아 옮겨 가요">
      <CommandInput placeholder="화면 이름" />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>맞는 화면이 없어요.</CommandEmpty>
        {reachableGroups(role, { slackBackup, opsRoles }).map((group) => (
          <CommandGroup key={group.key} heading={group.label}>
            {group.apps.map((app) => {
              const Icon = icons[app];
              return (
                <CommandItem key={app} value={`${APP_LABEL[app]} ${group.label} ${app}`} onSelect={() => pick(app)}>
                  <Icon aria-hidden />
                  {APP_LABEL[app]}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}

export function AppSidebar({
  role = "acting",
  current,
  appearance = "full",
  onAppClick,
  footer,
}: {
  role?: Role;
  current: AppKey;
  appearance?: "full" | "rail";
  onAppClick?: (app: AppKey) => boolean | void;
  /** 지금 앱 전용 링크(대협봇의 자동 제외된 기업·설정). 사이드바 아래쪽에 붙는다. */
  footer?: ReactNode;
}) {
  // 슬랙 백업(19기 이후 알럼나이)·운영팀 직책(대협·PR 팀 화면)은 /me에서 읽는다.
  const { slackBackup, opsRoles } = useNavAccess(role);
  const setSlideAnchor = useSideIndicator();
  // 갈 화면이 하나뿐인 알럼나이도 사이드바를 그린다 — 계정·테마·로그아웃이 모든 화면에서 같은 자리에 있게.
  const content = (
    <>
      {appearance === "rail" ? (
        <SidebarHeader className="ds-app-rail-brand">
          {/* 접힌 레일은 GH 앱 아이콘(펼치면 아래 가로형 로고로 바뀐다 — workspace-section-sidebar.css) */}
          <img data-variant="signature-blue" src={appIcon} width={32} height={32} alt="GH 어드민" style={{ borderRadius: 8 }} />
          <BrandLogo variant="inline-blue" width={160} decorative />
        </SidebarHeader>
      ) : (
        <SidebarBrand />
      )}
      <SidebarContent>
        <span ref={setSlideAnchor} hidden />
        {appearance === "rail" ? (
          <SidebarGroup>
            <SidebarGroupLabel>워크스페이스</SidebarGroupLabel>
            <SidebarGroupContent>
              <AppNavigationLinks
                role={role}
                current={current}
                slackBackup={slackBackup}
                opsRoles={opsRoles}
                iconOnly
              />
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <AppNavigationGroups
            role={role}
            current={current}
            slackBackup={slackBackup}
            opsRoles={opsRoles}
            onAppClick={onAppClick}
          />
        )}
      </SidebarContent>
      {/* 앱 전용 링크 → 테마·계정·로그아웃. (진짜 admin의) 다른 권한으로 보기는 계정 줄에 올리면 그 위에 뜬다(SidebarAccount). */}
      {appearance !== "rail" && (
        <SidebarFooter>
          {footer}
          <SidebarAccount role={role} />
        </SidebarFooter>
      )}
    </>
  );
  return (
    <Sidebar
      collapsible={appearance === "rail" ? "none" : "icon"}
      aria-label="워크스페이스 탐색"
      className={`dw-sidebar${appearance === "rail" ? " ds-app-rail" : ""}`}
    >
      <CommandPalette role={role} slackBackup={slackBackup} opsRoles={opsRoles} />
      {appearance === "rail" ? (
        <div className="ds-app-rail-content">{content}</div>
      ) : (
        <>
          {content}
          <SidebarRail />
        </>
      )}
    </Sidebar>
  );
}
