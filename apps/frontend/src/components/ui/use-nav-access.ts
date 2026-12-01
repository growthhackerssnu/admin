import { useEffect, useState } from "react";
import type { Role } from "@dhbot/ui-shell";

// 사이드바에 보일 화면을 정하는 /me 값: 슬랙 백업(19기 이후 알럼나이)과 운영팀 직책(대협·PR 팀 화면).
// role만으로는 모르니 사람마다 한 번만 읽는다. admin은 모든 화면이라 읽지 않는다.
// supabase·api는 필요할 때만 불러온다(이 셸을 쓰는 테스트가 supabase 설정 없이도 돌게).
export type NavAccess = { slackBackup: boolean; opsRoles: string[] };
let navCache: { userId: string; value: Promise<NavAccess> } | undefined;
export function useNavAccess(role: Role): NavAccess {
  const [access, setAccess] = useState<NavAccess>({ slackBackup: false, opsRoles: [] });
  useEffect(() => {
    if (role === "admin") return;
    let alive = true;
    (async () => {
      const [{ supabase }, { getMe }] = await Promise.all([
        import("@/lib/supabase"),
        import("@/portal/lib/api"),
      ]);
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) return;
      if (navCache?.userId !== session.user.id)
        navCache = {
          userId: session.user.id,
          value: getMe(session.access_token).then(
            (me) => ({ slackBackup: me.slackBackup, opsRoles: me.opsRoles ?? [] }),
            () => ({ slackBackup: false, opsRoles: [] }),
          ),
        };
      const value = await navCache.value;
      if (alive) setAccess(value);
    })();
    return () => {
      alive = false;
    };
  }, [role]);
  return role === "alumni" ? access : { ...access, slackBackup: true };
}
