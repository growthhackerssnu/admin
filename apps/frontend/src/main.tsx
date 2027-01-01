import React, { lazy, Suspense, useEffect } from "react";
import ReactDOM from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { useTheme } from "./lib/theme";
import "./lib/shortcuts";
import { Toaster } from "./components/ui/sonner";
import { LoadingScreen } from "./lib/LoadingScreen";
import { RequireApp } from "./portal/components/RequireApp";
import { dhHref, viewOfPath } from "./dh/dhRoutes";
import { ViewAsBar } from "./components/ui/view-as";
import { installViewAsHeader } from "./lib/viewAs";
import { installActivityTracking, trackPageView } from "./lib/activity";
import { installAccountPrefs } from "./lib/accountPrefs";
import { installStatusBarColor } from "./lib/statusBar";
import { installNewVersionCheck, reloadIfNewVersion } from "./lib/newVersion";
import { ScreenBoundary, reloadForNewVersion } from "./components/ui/screen-boundary";
import "@dhbot/ui-shell/src/app.css";
import "./design-system/globals.css";
import "./lib/brand.css";
import "./design-system/workspace.css";
import "./design-system/layout.css";
import "./design-system/christmas.css";
import "./design-system/season.css";
import { useSeason } from "./lib/season";
import { SeasonDecor as ThemeDecor } from "./components/season/SeasonDecor";

// /admin(회원 관리)은 hr 승인 큐와 같은 밝은 앱 화면이라 hr 레이아웃(브랜드 테마) 안에서 보인다.
const AdminMembers = lazy(() =>
  import("./portal/pages/AdminMembers").then((m) => ({
    default: m.AdminMembers,
  })),
);
const AdminCosts = lazy(() =>
  import("./portal/pages/AdminCosts").then((m) => ({
    default: m.AdminCosts,
  })),
);
// 로그인·index는 공통 디자인 시스템와 함께 지연 로딩되는 portal 레이아웃 안에서 보인다.
// /admin(회원 관리)은 아래 hr 레이아웃(밝은 앱 화면) 쪽이다.
const PortalLayout = lazy(() => import("./portal/PortalLayout"));
const AdminLayout = lazy(() => import("./portal/AdminLayout"));
const Login = lazy(() =>
  import("./portal/pages/Login").then((m) => ({ default: m.Login })),
);
const Index = lazy(() =>
  import("./portal/pages/Index").then((m) => ({ default: m.Index })),
);

// 화면별 코드는 처음 들어갈 때만 불러온다. 한 번 불러오면 이후 이동은 새로고침 없다.
const DhReviewWorkspace = lazy(
  () => import("./dh/listup/review/LiveReviewWorkspace"),
);
// hr 화면 전용 겉옷(테마·폰트). hr 라우트 전체를 이 레이아웃 라우트로 감싼다.
const HrLayout = lazy(() => import("./hr/HrLayout"));
const HrDirectory = lazy(() =>
  import("./hr/pages/Directory").then((m) => ({ default: m.Directory })),
);
const HrProfileDetail = lazy(() =>
  import("./hr/pages/ProfileDetail").then((m) => ({
    default: m.ProfileDetail,
  })),
);
const MyPage = lazy(() => import("./portal/pages/MyPage"));
const HrTree = lazy(() => import("./hr/tree/TreePage").then((m) => ({ default: m.TreePage })));
const HrMyRequests = lazy(() =>
  import("./hr/pages/MyRequests").then((m) => ({ default: m.MyRequests })),
);
const ProjectList = lazy(() =>
  import("./projects/pages/ProjectList").then((m) => ({
    default: m.ProjectList,
  })),
);
const ProjectDetail = lazy(() =>
  import("./projects/pages/ProjectDetail").then((m) => ({
    default: m.ProjectDetail,
  })),
);
const Nut = lazy(() => import("./nut"));
const Attendance = lazy(() => import("./attendance"));
const Slack = lazy(() => import("./slack"));
const SiteEditor = lazy(() => import("./site"));
const Publish = lazy(() => import("./site/Publish"));
const Quests = lazy(() => import("./quest"));
const Recruit = lazy(() => import("./recruit"));
const HrSettings = lazy(() => import("./recruit/Settings"));
const SlackCallback = lazy(() => import("./slack/OAuthCallback"));
const McpConnect = lazy(() => import("./portal/pages/McpConnect"));

// 화면 코드를 불러오는 짧은 동안 보이는 자리표시. 로그인·index는 공통 배경 화면이라 같은 색
// 바탕만 깔아서(CSS 파일이 아직 안 왔으므로 인라인) 흰/회색 스켈레톤이 번쩍이지 않게 한다.
const AUTH_PATHS = ["/", "/login", "/index"];
// 밝은 앱 화면(hr·프로젝트·회원 관리·dh·nut)의 주소 — 이 화면들은 파란 점 로딩 화면을 쓴다.
function isAppScreenPath(pathname: string) {
  return /^\/(mypage|hr|admin|dh|nut|pr|slack)(\/|$)/.test(pathname) && pathname !== "/slack/callback";
}
function RouteFallback() {
  const { pathname } = useLocation();
  if (AUTH_PATHS.includes(pathname)) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "var(--ds-surface-canvas)",
        }}
      />
    );
  }
  // hr·회원 관리는 데이터 로딩 단계와 같은 로딩 화면(파란 점)을 이어서 보여준다.
  if (isAppScreenPath(pathname)) return <LoadingScreen />;
  return (
    <LoadingScreen />
  );
}

function SiteHome() {
  useEffect(() => window.location.replace("/site/index.html"), []);
  return null;
}

// 대외협력 화면 입구. 경로가 화면을 정한다(/dh/sales 등). /dh·/dh/listup·/dh?view=… 예전 주소는 새 주소로 옮긴다.
function DhEntry() {
  const location = useLocation();
  const href = dhHref(new URLSearchParams(location.search));
  const legacy = location.pathname === "/dh" || location.pathname === "/dh/" || location.pathname === "/dh/listup";
  // 경로 주소인데 ?view=가 다른 화면을 가리키면(화면 안에서 예전 방식으로 옮긴 경우) 그 경로로.
  const current = viewOfPath(location.pathname) ?? "discovery";
  const target = new URLSearchParams(location.search).get("view");
  const stray = target !== null && !["review", "messages", "collection"].includes(target) && target !== current;
  if (legacy || stray) return <Navigate to={{ pathname: href.split("?")[0], search: href.split("?")[1] ?? "", hash: location.hash }} replace />;
  // 대협 설정은 팀장만(사이드바와 같은 규칙). 다른 권한으로 보기로 바꿔도 주소가 그대로면 여기서 막는다.
  // 자동 제외된 기업 탭(?section=excluded)만은 대협 팀원도 연다 — 화면은 팀원에게 그 탭만 보여준다(SettingsPage).
  if (current === "settings") {
    const app = new URLSearchParams(location.search).get("section") === "excluded" ? "dhExcluded" : "dhSettings";
    return <RequireApp app={app}><DhReviewWorkspace /></RequireApp>;
  }
  return <DhReviewWorkspace />;
}

function PrefixRedirect({ from, to }: { from: string; to: string }) {
  const location = useLocation();
  return <Navigate to={{ pathname: to + location.pathname.slice(from.length), search: location.search, hash: location.hash }} replace />;
}

installViewAsHeader();
installActivityTracking();
installAccountPrefs();
installStatusBarColor();
installNewVersionCheck();

// 새로 배포되면 열어 둔 화면이 요청하는 옛 코드 파일이 없다 — 한 번 새로고침해서 새 버전을 받는다(screen-boundary.tsx).
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForNewVersion()) event.preventDefault();
});

function RoutesBoundary({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation();
  useEffect(() => {
    // 새 배포가 있으면 새로고침한다 — 이 조회는 새 코드가 다시 기록한다.
    if (!reloadIfNewVersion()) trackPageView(pathname + search);
  }, [pathname, search]);
  return <ScreenBoundary resetKey={pathname}>{children}</ScreenBoundary>;
}

function SeasonDecor() {
  const { theme, people } = useSeason();
  return <ThemeDecor theme={theme} people={people} />;
}

function Root() {
  const { resolved } = useTheme();
  return (
    <>
        <Toaster theme={resolved} position="top-center" richColors closeButton />
        {/* v7_startTransition: 탭을 옮길 때 새 화면 코드를 받는 동안 빈 로딩 화면 대신 지금 화면을 그대로 둔다(깜빡임 방지). */}
        <BrowserRouter future={{ v7_startTransition: true }}>
          <ViewAsBar />
          <SeasonDecor />
          <RoutesBoundary>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              {/* portal: "/"는 Google OAuth redirectTo(origin) 착지점이기도 하다 */}
              <Route element={<PortalLayout />}>
                <Route path="/" element={<Login />} />
                <Route path="/login" element={<Login />} />
                <Route path="/index" element={<Index />} />
                <Route path="/mcp/connect" element={<McpConnect />} />
              </Route>

              {/* dh·nut·출석체크는 role이 맞지 않으면(예: alumni) 화면 대신 안내를 보여준다.
                  /admin은 AdminMembers가 자체 가드를 갖고 있다. */}

              <Route element={<HrLayout />}>
                {/* 섹션 뿌리 주소(/hr·/admin·/nut·/pr·/slack)는 화면 경로로 옮긴다(roleNav.ts APP_PATH). */}
                <Route path="/mypage" element={<MyPage />} />
                <Route path="/hr" element={<PrefixRedirect from="/hr" to="/hr/directory" />} />
                <Route path="/hr/directory" element={<HrDirectory />} />
                <Route
                  path="/hr/people/:notionPageId"
                  element={<HrProfileDetail />}
                />
                <Route path="/hr/people/:notionPageId/tree" element={<HrTree />} />
                <Route path="/hr/requests" element={<HrMyRequests />} />
                {/* 옛 승인 큐 주소는 PR '승인 요청'으로 옮겼다. */}
                <Route path="/hr/admin" element={<Navigate to="/pr/publish?tab=profiles" replace />} />
                <Route
                  path="/hr/recruit"
                  element={
                    <RequireApp app="recruit">
                      <Recruit />
                    </RequireApp>
                  }
                />
                <Route
                  path="/hr/settings"
                  element={
                    <RequireApp app="hrSettings">
                      <HrSettings />
                    </RequireApp>
                  }
                />
                <Route
                  path="/hr/quests"
                  element={
                    <RequireApp app="quest">
                      <Quests />
                    </RequireApp>
                  }
                />
                {/* 프로젝트(백서)는 모든 role이 들어온다 — 본문 열람 범위는 백엔드가 정한다. */}
                <Route path="/dh/projects" element={<ProjectList />} />
                <Route
                  path="/dh/projects/:notionPageId"
                  element={<ProjectDetail />}
                />
                {/* 예전 주소: /projects → /dh/projects */}
                <Route path="/projects/*" element={<PrefixRedirect from="/projects" to="/dh/projects" />} />
                <Route path="/admin" element={<PrefixRedirect from="/admin" to="/admin/members" />} />
                {/* 관리자 탭 셋은 틀(사이드바) 하나를 같이 써서 탭을 옮겨도 다시 그려지지 않는다(portal/AdminLayout). */}
                <Route element={<RequireApp app="admin"><AdminLayout /></RequireApp>}>
                  <Route path="/admin/members" element={<AdminMembers />} />
                  {/* API 키 탭은 없앴다(MCP는 로그인으로 연결). 예전 주소는 회원 관리로. */}
                  <Route path="/admin/ghbot" element={<Navigate to="/admin/members" replace />} />
                  <Route path="/admin/costs" element={<AdminCosts />} />
                </Route>
                {/* 대협·NUT도 그핵드인·관리자와 같은 밝은 앱 화면(테마·폰트)으로 보인다. */}
                {/* 대외협력: /dh/discovery·/dh/sales(…)·/dh/settings (dh/dhRoutes.ts). /dh?view=… 예전 주소는 DhEntry가 옮긴다. */}
                <Route
                  path="/dh/*"
                  element={
                    <RequireApp app="dh">
                      <DhEntry />
                    </RequireApp>
                  }
                />
                <Route path="/dh" element={<DhEntry />} />
                <Route path="/nut" element={<PrefixRedirect from="/nut" to="/nut/overview" />} />
                <Route
                  path="/nut/*"
                  element={
                    <RequireApp app="nut">
                      <Nut />
                    </RequireApp>
                  }
                />
                {/* 세금은 회장단·총무·admin만(roleNav TEAM_APPS.nutTax, 백엔드 nut/lib/auth.ts canSeeTax). */}
                <Route path="/nut/tax" element={<RequireApp app="nutTax"><Nut /></RequireApp>} />
                <Route path="/attendance" element={<Navigate to="/nut/attendance" replace />} />
                <Route
                  path="/nut/attendance"
                  element={
                    <RequireApp app="attendance">
                      <Attendance />
                    </RequireApp>
                  }
                />
                <Route path="/pr" element={<PrefixRedirect from="/pr" to="/pr/edit" />} />
                <Route
                  path="/pr/edit"
                  element={
                    <RequireApp app="site">
                      <SiteEditor />
                    </RequireApp>
                  }
                />
                <Route
                  path="/pr/publish"
                  element={
                    <RequireApp app="sitePublish">
                      <Publish />
                    </RequireApp>
                  }
                />
                <Route path="/pr/staging" element={<Navigate to="/pr/publish" replace />} />
                {/* 승인 요청은 미리보기·공개의 프로필 변경·프로젝트 변경 탭이 됐다. */}
                <Route path="/pr/approvals" element={<ApprovalsRedirect />} />
                <Route path="/slack" element={<PrefixRedirect from="/slack" to="/slack/backup" />} />
                <Route
                  path="/slack/backup"
                  element={
                    <RequireApp app="slack">
                      <Slack />
                    </RequireApp>
                  }
                />
              </Route>

              {/* 슬랙 로그인 팝업이 돌아오는 곳. code를 부모 창(/slack)에 넘기고 닫힌다. */}
              <Route path="/slack/callback" element={<SlackCallback />} />

              {/* PR 홈페이지(ghsnu.com 복제본)는 public/site/의 정적 페이지다. /site만 치면 첫 화면으로. 편집은 /pr. */}
              <Route path="/site" element={<SiteHome />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          </RoutesBoundary>
        </BrowserRouter>
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

// 예전 /pr/approvals?tab=projects 주소를 미리보기·공개의 같은 탭으로.
function ApprovalsRedirect() {
  const tab = new URLSearchParams(window.location.search).get("tab") === "projects" ? "projects" : "profiles";
  return <Navigate to={`/pr/publish?tab=${tab}`} replace />;
}
