import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

// 마지막으로 알게 된 세션. 화면(탭)을 옮길 때마다 undefined(로딩)에서 시작하면 전체 로딩 화면이 번쩍여서,
// 이미 알면 그 값으로 시작하고 뒤에서 다시 맞춘다.
let last: Session | null | undefined;

// Supabase는 브라우저 탭에 돌아올 때마다(visibilitychange) 같은 세션을 새 객체로 다시 알리고(SIGNED_IN),
// 토큰을 새로 받을 때도(TOKEN_REFRESHED) 새 객체를 준다. 화면들은 [session]이 바뀌면 데이터를 처음부터 다시 받으므로
// 같은 사람이면 객체를 바꾸지 않고 내용(토큰·만료 시각)만 새 값으로 채운다. 사람이 바뀌거나 로그아웃할 때만 새 값이 된다.
function keep(prev: Session | null | undefined, next: Session | null): Session | null {
  if (prev && next && prev.user.id === next.user.id) return Object.assign(prev, next);
  return next;
}

// 로딩 중엔 undefined, 로그인 안 됐으면 null, 로그인됐으면 Session.
export function useSession() {
  const [session, setSessionState] = useState<Session | null | undefined>(last);

  useEffect(() => {
    const setSession = (next: Session | null) => setSessionState((last = keep(last, next)));
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return session;
}
