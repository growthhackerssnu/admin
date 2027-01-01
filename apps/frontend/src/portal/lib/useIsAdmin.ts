import { useEffect, useState } from "react";
import { getMe } from "./api";

// 관리자 화면(회원 관리·비용)이 같이 쓰는 관리자 확인(관리자 계정과 회장·부회장·총무). 탭을 옮길 때마다 /me를 기다리며
// 전체 로딩 화면이 번쩍이지 않게 지난 결과를 먼저 쓰고 뒤에서 다시 확인한다(계정을 바꾸면 화면을 새로 읽는다).
let last: boolean | undefined;

/** undefined = 아직 확인 중. */
export function useIsAdmin(accessToken: string | undefined) {
  const [isAdmin, setIsAdmin] = useState(last);
  useEffect(() => {
    if (!accessToken) return;
    let alive = true;
    void getMe(accessToken)
      .then((me) => me.role === "admin" || me.opsRoles.some((r) => r === "president" || r === "vice_president" || r === "treasurer"), () => false)
      .then((value) => {
        last = value;
        if (alive) setIsAdmin(value);
      });
    return () => {
      alive = false;
    };
  }, [accessToken]);
  return isAdmin;
}
