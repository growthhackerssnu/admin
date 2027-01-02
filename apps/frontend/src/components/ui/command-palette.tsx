import { useEffect, useState } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { CornerDownRight, type LucideIcon } from "lucide-react";
import { APP_LABEL, APP_PATH, isExternalPath, reachableApps, reachableGroups, type AppKey, type Role } from "@dhbot/ui-shell";
import { useSession } from "@/lib/useSession";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { CompanyLogo } from "./company-logo";
import { RoundAvatar } from "./person-avatar";

type Access = { role: Role; slackBackup: boolean; opsRoles: readonly string[] };
type Icon = LucideIcon;
/** 사이드바가 넘겨 준다: 같은 아이콘, 누르자마자 사이드바 표시 옮기기. */
type Props = Access & { icons: Record<AppKey, Icon>; onPickApp: (app: AppKey) => void };

/**
 * 화면 안의 탭. 주소로 열리는 것만 둔다. can은 화면에 들어갈 수 있는 사람 중 그 탭을 보는 사람(화면 코드와 같은 규칙).
 * 탭을 더하거나 숨기는 규칙을 바꾸면 여기도 같이 바꾼다.
 */
const finance = ({ role, opsRoles }: Access) => role === "admin" || opsRoles.includes("treasurer"); // NUT canEditFinance
const TABS: { app: AppKey; label: string; path: string; can?: (a: Access) => boolean }[] = [
  { app: "admin", label: "회원 관리", path: "/admin/members" },
  { app: "admin", label: "비용", path: "/admin/costs" },
  { app: "nut", label: "요약", path: "/nut/overview?tab=overview" },
  { app: "nut", label: "거래 내역", path: "/nut/overview?tab=ledger" },
  { app: "nut", label: "청구서", path: "/nut/overview?tab=claims", can: finance },
  { app: "nutBudget", label: "프로젝트", path: "/nut/budget?tab=contracts" },
  { app: "nutBudget", label: "설정", path: "/nut/budget?tab=settings", can: finance },
  { app: "nutBudget", label: "환급 계좌", path: "/nut/budget?tab=accounts", can: finance },
  { app: "nutTax", label: "법인세", path: "/nut/tax?tab=corporate" },
  { app: "nutTax", label: "부가세", path: "/nut/tax?tab=vat" },
  { app: "nutTax", label: "원천징수세", path: "/nut/tax?tab=withholding" },
  { app: "attendance", label: "벌점·벌금", path: "/nut/attendance" },
  { app: "attendance", label: "캘린더", path: "/nut/attendance?tab=calendar" },
  { app: "attendance", label: "목록", path: "/nut/attendance?tab=list" },
  { app: "dhSales", label: "이번 주", path: "/dh/sales" },
  { app: "dhSales", label: "파이프라인", path: "/dh/sales/pipeline" },
  { app: "dhSales", label: "재컨택할 곳", path: "/dh/sales/recontact" },
  { app: "dhSales", label: "기업 목록", path: "/dh/sales/pipeline?lens=companies" },
  { app: "dh", label: "기업 검토", path: "/dh/discovery?view=review" },
  { app: "dh", label: "메시지", path: "/dh/discovery?view=messages" },
  { app: "dh", label: "수집·조사 현황", path: "/dh/discovery?view=collection" },
  // dh/listup/review/SettingsPage.tsx settingsSections (무거운 화면이라 가져오지 않고 적어 둔다)
  { app: "dhSettings", label: "수주 분기", path: "/dh/settings?section=quarter" },
  { app: "dhSettings", label: "검토 큐와 배정", path: "/dh/settings?section=queue" },
  { app: "dhSettings", label: "메일 양식", path: "/dh/settings?section=templates" },
  { app: "dhSettings", label: "자동 제외된 기업", path: "/dh/settings?section=excluded" },
  { app: "hr", label: "디렉토리", path: "/hr/directory" },
  { app: "hr", label: "내 수정 요청", path: "/hr/requests", can: ({ role }) => role !== "admin" }, // HrNav
  // recruit/Settings.tsx SECTIONS
  { app: "hrSettings", label: "모집 설정", path: "/hr/settings?section=recruiting" },
  { app: "hrSettings", label: "서류 평가 항목", path: "/hr/settings?section=document" },
  { app: "hrSettings", label: "면접 평가 항목", path: "/hr/settings?section=interview" },
  { app: "hrSettings", label: "면접 대본·자료", path: "/hr/settings?section=script" },
  { app: "hrSettings", label: "퀘스트 데이터", path: "/hr/settings?section=quest" },
  { app: "hrSettings", label: "드라이브 연결", path: "/hr/settings?section=drive" },
  { app: "hrSettings", label: "Slack 초대 메일", path: "/hr/settings?section=invite" },
  { app: "hrSettings", label: "기록 삭제", path: "/hr/settings?section=purge" },
  { app: "sitePublish", label: "페이지 변경", path: "/pr/publish?tab=pages" },
  { app: "sitePublish", label: "프로필 변경", path: "/pr/publish?tab=profiles" },
  { app: "sitePublish", label: "프로젝트 변경", path: "/pr/publish?tab=projects" },
];

/** 띄어 쓴 낱말이 모두 들어 있어야 나온다(이름 사이를 건너뛰는 퍼지 매치는 안 한다). 이름이 정확히 같으면 맨 위, 이름으로 시작하면 그다음. */
function match(_value: string, search: string, keywords: string[] = []) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const [name = "", ...rest] = keywords.map((k) => k.toLowerCase());
  const text = [name, ...rest].join(" ");
  if (!words.every((w) => text.includes(w))) return 0;
  const q = words.join(" ");
  return name === q ? 1 : name.startsWith(q) ? 0.8 : name.includes(q) ? 0.6 : 0.4;
}

type Look = "person" | "project" | "company";
type Hit = { key: string; label: string; sub?: string; path: string; photo?: string | null; domain?: string | null };
type Recent = Hit & { heading: string; look: Look };

// 최근 고른 회원·프로젝트·기업(이 브라우저, 계정마다 따로). 아무것도 안 쳤을 때 맨 위에 보인다.
const RECENT_MAX = 3;
const recentKey = (userId: string) => `admin:palette-recent:${userId}`;
function readRecent(userId: string): Recent[] {
  try {
    const value = JSON.parse(localStorage.getItem(recentKey(userId)) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
function saveRecent(userId: string, hit: Recent) {
  const next = [hit, ...readRecent(userId).filter((r) => r.path !== hit.path)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify(next));
  } catch {
    // 저장 못 하면 최근 목록만 안 생긴다.
  }
}
type Found = { people: Hit[]; projects: Hit[]; nutProjects: Hit[] };

/** ⌘K(윈도우는 Ctrl+K): 화면·탭·회원·프로젝트·기업을 이름으로 찾아 옮겨 간다. 무엇이 나오는지는 사이드바와 같은 권한을 따르고, 데이터는 서버가 그 사람에게 주는 것만 쓴다. */
export function CommandPalette(props: Props) {
  return useInRouterContext() ? <RouterPalette {...props} /> : <Palette {...props} go={(path) => window.location.assign(path)} />;
}
function RouterPalette(props: Props) {
  const navigate = useNavigate();
  return <Palette {...props} go={navigate} />;
}

function Palette({ go, icons, onPickApp, ...access }: Props & { go: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [companies, setCompanies] = useState<Hit[]>([]);
  const session = useSession();
  const apps = reachableApps(access.role, access);

  // 한글 입력 중이면 key가 "ㅏ"라서 키 자리(code)로 본다.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "KeyK" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 처음 열 때 한 번 받는다. 하나가 실패해도(권한 없음 등) 나머지는 보인다.
  const userId = session?.user.id;
  const token = session?.access_token;
  const canNutBudget = apps.includes("nutBudget");
  useEffect(() => {
    if (!open || found || !token || !userId) return;
    const none = () => [] as Hit[];
    void Promise.all([
      import("@/hr/lib/api")
        .then(({ getPeople }) => getPeople(token, userId))
        .then((people) =>
          people.map((p) => ({ key: p.notionPageId, label: p.name, sub: `${p.cohort}기`, path: `/hr/people/${p.notionPageId}`, photo: p.profileImageUrl })),
        )
        .catch(none),
      import("@/projects/api")
        .then(({ getProjects, projectPath }) =>
          getProjects(userId).then(({ projects }) =>
            projects.map((p) => ({ key: p.notionPageId, label: p.title, sub: p.quarter ?? undefined, path: projectPath(p.notionPageId), photo: p.thumbnailUrl })),
          ),
        )
        .catch(none),
      canNutBudget
        ? import("@/nut/api")
            .then(({ contractApi }) => contractApi.projects(""))
            .then((list) =>
              list.filter((p) => p.status !== "cancelled").map((p) => ({ key: p.id, label: p.company, sub: p.label, path: `/nut/budget?tab=contracts&project=${encodeURIComponent(p.id)}` })),
            )
            .catch(none)
        : none(),
    ]).then(([people, projects, nutProjects]) => setFound({ people, projects, nutProjects }));
  }, [open, found, token, userId, canNutBudget]);

  // 기업은 대외협력 권한이 있을 때만, 치는 대로 서버에서 찾는다(목록이 커서 미리 받지 않는다).
  const canCompanies = apps.includes("dhSales");
  useEffect(() => {
    if (!open || !canCompanies || !query.trim()) return setCompanies([]);
    let stale = false;
    const timer = setTimeout(() => {
      void import("@/dh/sales/salesApi").then(({ SalesApi, salesPath }) =>
        new SalesApi()
          .searchCompanies(query)
          .then((rows) => !stale && setCompanies(rows.map((c) => ({ key: c.id, label: c.name, sub: c.description, path: salesPath.company(c.id), domain: c.domain }))))
          .catch(() => !stale && setCompanies([])),
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [open, canCompanies, query]);

  const pick = (path: string, app?: AppKey) => {
    setOpen(false);
    setQuery("");
    if (isExternalPath(path)) return void window.open(path, "_blank", "noopener,noreferrer");
    if (app) onPickApp(app);
    go(path);
  };
  const typed = query.trim().length > 0;
  // 지금 권한으로 못 가는 곳(다른 권한으로 보기 등)은 최근 목록에서도 뺀다.
  const recent = userId && open && !typed
    ? readRecent(userId).filter((r) => (r.heading !== "기업" || canCompanies) && (r.heading !== "NUT 프로젝트" || canNutBudget))
    : [];
  const tabs = TABS.filter((t) => apps.includes(t.app) && (!t.can || t.can(access)));
  const row = (hit: Hit, heading: string, look: Look, prefix = heading) => (
    <CommandItem
      key={`${prefix}:${hit.key}`}
      value={`${prefix}:${hit.key}`}
      keywords={[hit.label, hit.sub ?? ""]}
      onSelect={() => {
        if (userId) saveRecent(userId, { ...hit, heading, look });
        pick(hit.path);
      }}
    >
      {look === "company" ? <CompanyLogo name={hit.label} domain={hit.domain} size={24} /> : <RoundAvatar src={hit.photo} size={24} name={hit.label} square={look === "project"} />}
      <span>{hit.label}</span>
      {hit.sub && <span className="ml-auto text-muted-foreground">{hit.sub}</span>}
    </CommandItem>
  );
  const hits = (heading: string, list: Hit[] | undefined, look: Look) =>
    typed &&
    list &&
    list.length > 0 && (
      <CommandGroup heading={heading}>
        {list.map((hit) => row(hit, heading, look))}
      </CommandGroup>
    );

  return (
    <CommandDialog filter={match} open={open} onOpenChange={setOpen} title="찾기" description="화면, 회원, 프로젝트, 기업을 이름으로 찾아요">
      <CommandInput placeholder="화면, 회원, 프로젝트, 기업" value={query} onValueChange={setQuery} />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>맞는 결과가 없어요.</CommandEmpty>
        {recent.length > 0 && <CommandGroup heading="최근">{recent.map((r) => row(r, r.heading, r.look, "최근"))}</CommandGroup>}
        {reachableGroups(access.role, access).map((group) => (
          <CommandGroup key={group.key} heading={group.label}>
            {group.apps.map((app) => {
              const Icon = icons[app];
              return (
                <CommandItem key={app} value={`app:${app}`} keywords={[APP_LABEL[app], group.label]} onSelect={() => pick(APP_PATH[app], app)}>
                  <Icon aria-hidden />
                  {APP_LABEL[app]}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
        {typed && tabs.length > 0 && (
          <CommandGroup heading="탭">
            {tabs.map((t) => (
              <CommandItem key={t.path} value={`tab:${t.path}`} keywords={[t.label, APP_LABEL[t.app]]} onSelect={() => pick(t.path, t.app)}>
                <CornerDownRight aria-hidden />
                <span>
                  {APP_LABEL[t.app]} <span className="text-muted-foreground">›</span> {t.label}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {hits("회원", found?.people, "person")}
        {hits("프로젝트", found?.projects, "project")}
        {hits("기업", companies, "company")}
        {hits("NUT 프로젝트", found?.nutProjects, "company")}
      </CommandList>
    </CommandDialog>
  );
}

