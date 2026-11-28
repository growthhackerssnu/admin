import { useEffect, useSyncExternalStore } from "react";
import type { AppKey } from "@dhbot/ui-shell";

// 사이드바 알림 배지(GET /api/v1/me/notifications). 사이드바가 여러 개 떠 있어도(묶음마다 하나) 요청은
// 하나만 나가도록 개수를 모듈에 한 벌 두고 나눠 쓴다. 창에 돌아오거나 1분마다 다시 읽고,
// 승인·청구서 처리 직후에는 그 화면이 refreshNotifications()를 부른다.
// 다른 권한으로 보기(X-View-As)는 lib/viewAs.ts가 fetch에 붙여 준다.
// supabase·api는 처음 쓸 때 불러온다(이 사이드바를 그리는 테스트가 supabase 설정 없이도 돌게).

export type NotificationCounts = Partial<Record<AppKey, number>>;

const REFRESH_MS = 60_000;
let counts: NotificationCounts = {};
let userId: string | undefined;
let inflight: Promise<void> | undefined;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function emit(next: NotificationCounts) {
  counts = next;
  listeners.forEach((listener) => listener());
}

export function refreshNotifications(): Promise<void> {
  inflight ??= (async () => {
    try {
      const [{ supabase }, { getNotifications }] = await Promise.all([
        import("@/lib/supabase"),
        import("@/portal/lib/api"),
      ]);
      const session = (await supabase.auth.getSession()).data.session;
      // 다른 계정으로 바뀌었으면 이전 사람의 숫자를 먼저 지운다.
      if (session?.user.id !== userId) {
        userId = session?.user.id;
        emit({});
      }
      if (session) emit((await getNotifications(session.access_token)).counts);
    } catch {
      // 알림은 부가 기능이라 실패하면 지난 숫자를 그대로 둔다.
    } finally {
      inflight = undefined;
    }
  })();
  return inflight;
}

function onFocus() {
  if (document.visibilityState === "visible") void refreshNotifications();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = setInterval(onFocus, REFRESH_MS);
    window.addEventListener("focus", onFocus);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    }
  };
}

export function useNotifications(): NotificationCounts {
  // 화면을 옮길 때마다 사이드바가 다시 그려지므로, 그때마다 한 번 새로 읽는다(동시 요청은 하나로 합친다).
  useEffect(() => {
    void refreshNotifications();
  }, []);
  return useSyncExternalStore(subscribe, () => counts, () => counts);
}
