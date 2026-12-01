import { AppButton as Button } from "@/components/ui/app-button";
import { AppRoleContext } from "@/components/ui/app-shell";
import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { APP_LABEL, appAudience, reachableApps, type AppKey } from "@dhbot/ui-shell";
import { NoAccess } from "@/components/ui/no-access";
import { ApiClientError, getMe, type Me } from "../lib/api";
import { useSession } from "../../lib/useSession";
import { signOut } from "../../lib/supabase";

// 화면 접근 가드. 로그인한 계정의 role이 이 화면(app)에 들어갈 수 있는지
// `reachableApps(role)`(SidePane·index 화면과 같은 유일한 소스)로 확인하고,
// 못 들어가면 공통 권한 없음 화면(NoAccess)을 보여준다. 팀 화면(대협·PR)은 운영팀 직책(/me opsRoles)으로 판단한다.
//
// 이 가드는 "화면 껍데기"를 막는 UX용이다. 데이터 자체는 백엔드가 이미 role별로
// 막고 있다(예: alumni는 dh API가 403) — 주소창에 /dh를 직접 쳐서 들어와도
// 데이터는 못 보지만, 화면이 그냥 열리면 혼란스러우니 여기서 안내한다.
let meCache: { userId: string; me: Me } | undefined;

export function RequireApp({
  app,
  children,
}: {
  app: AppKey;
  children: ReactNode;
}) {
  const session = useSession();
  const userId = session?.user.id;
  // 탭을 옮길 때마다 /me를 기다리며 스켈레톤이 깜빡이지 않게, 같은 사람의 지난 값을 먼저 쓰고 뒤에서 새로 받는다.
  const [me, setMe] = useState<Me | undefined>(() =>
    meCache && meCache.userId === userId ? meCache.me : undefined,
  );
  const [error, setError] = useState<string>();

  const token = session?.access_token;
  useEffect(() => {
    if (!token || !userId) return;
    if (meCache?.userId === userId) setMe(meCache.me);
    (async () => {
      try {
        const next = await getMe(token);
        meCache = { userId, me: next };
        setMe(next);
      } catch (e) {
        setError(
          e instanceof ApiClientError
            ? e.message
            : "계정 정보를 불러오지 못했습니다.",
        );
      }
    })();
  }, [token, userId]);

  if (session === null) return <Navigate to="/login" replace />;

  if (session === undefined || (!me && !error)) {
    return (
      <main>
        <div className="grid gap-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-4" />
          ))}
        </div>
      </main>
    );
  }

  if (!me) {
    return (
      <main>
        <Alert variant="destructive" className="flex items-center gap-3">
          <CircleAlertIcon />
          <AlertTitle className="flex-1">{error ?? "계정 정보를 불러오지 못했습니다."}</AlertTitle>
          <Button onClick={() => void signOut()}>로그아웃</Button>
        </Alert>
      </main>
    );
  }

  if (!reachableApps(me.role, { slackBackup: me.slackBackup, opsRoles: me.opsRoles }).includes(app)) {
    return <NoAccess what={APP_LABEL[app]} audience={appAudience(app)} />;
  }

  return (
    <AppRoleContext.Provider value={me.role}>
      {children}
    </AppRoleContext.Provider>
  );
}
