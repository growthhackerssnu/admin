import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

// 마지막으로 알게 된 세션. 화면(탭)을 옮길 때마다 undefined(로딩)에서 시작하면 전체 로딩 화면이 번쩍여서,
// 이미 알면 그 값으로 시작하고 뒤에서 다시 맞춘다.
let last: Session | null | undefined;

// 로딩 중엔 undefined, 로그인 안 됐으면 null, 로그인됐으면 Session.
export function useSession() {
  const [session, setSessionState] = useState<Session | null | undefined>(last);

  useEffect(() => {
    const setSession = (next: Session | null) => setSessionState((last = next));
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return session;
}
