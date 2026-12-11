import { useEffect, useState } from "react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AuthLoading, AuthStage } from "../components/AuthStage";
import { signInWithGoogle } from "../../lib/supabase";
import { useSession } from "../../lib/useSession";
import { getMe, type Me } from "../lib/api";

// /mcp/connect — Claude(claude.ai·Claude Code)에 GH 어드민을 연결하는 허용 화면.
// 백엔드 /api/mcp/oauth/authorize가 여기로 보낸다. 로그인 → "허용" → 인가 코드를 붙여 Claude로 돌아간다.
export const AFTER_LOGIN_KEY = "gh-after-login";
const BASE_URL = import.meta.env.VITE_API_BASE_URL;

export default function McpConnect() {
  const session = useSession();
  const params = new URLSearchParams(window.location.search);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // 서버(/api/mcp/oauth/approve)는 활동 중인 acting·admin만 허용한다 — 다른 사람에겐 허용 버튼 대신 안내.
  const [me, setMe] = useState<Me | null>();
  const token = session?.access_token;
  useEffect(() => {
    if (token) getMe(token).then(setMe, () => setMe(null));
  }, [token]);
  const clientName = params.get("client_name") || "Claude";
  let redirectHost = "";
  try {
    redirectHost = new URL(params.get("redirect_uri") ?? "").host;
  } catch {
    /* 아래에서 잘못된 요청으로 보여준다 */
  }

  if (session === undefined || (session && me === undefined))
    return (
      <AuthStage>
        <AuthLoading />
      </AuthStage>
    );

  const login = () => {
    try {
      sessionStorage.setItem(
        AFTER_LOGIN_KEY,
        window.location.pathname + window.location.search,
      );
    } catch {
      /* 저장 못 하면 로그인 뒤 첫 화면으로 간다 */
    }
    void signInWithGoogle();
  };

  const allow = async () => {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${BASE_URL}/api/mcp/oauth/approve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          clientId: params.get("client_id"),
          redirectUri: params.get("redirect_uri"),
          state: params.get("state") ?? undefined,
          codeChallenge: params.get("code_challenge"),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok)
        throw new Error(json?.error?.message ?? "연결하지 못했어요.");
      window.location.assign(json.data.redirect);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "연결하지 못했어요.");
    }
  };

  const invalid =
    !params.get("client_id") || !redirectHost || !params.get("code_challenge");
  return (
    <AuthStage>
      <div className="auth-center px-4">
        <div className="login-card w-full max-w-sm">
          <div className="login-card-body flex flex-col gap-3">
            <h1 className="login-card-title">{clientName}에 GH 어드민 연결</h1>
            {invalid ? (
              <p className="login-card-sub">
                연결 요청이 잘못됐어요. Claude에서 다시 연결하세요.
              </p>
            ) : (
              <>
                <p className="login-card-sub">
                  {clientName}가 내 권한으로 사람·기업·컨택·프로젝트·할 일{" "}
                  {"(회장단·총무는 예산)"}과 노션·드라이브를 <b>읽을</b> 수 있게
                  돼요. 고치거나 보내지는 않아요.
                  <br />
                  돌아갈 곳: {redirectHost}
                </p>
                {session && (!me || (me.role !== "acting" && me.role !== "admin")) ? (
                  <p className="login-card-sub">
                    활동 중인 회원만 연결할 수 있어요. ({session.user.email})
                  </p>
                ) : session ? (
                  <Button type="primary" loading={busy} onClick={allow}>
                    허용 ({session.user.email})
                  </Button>
                ) : (
                  <Button type="primary" onClick={login}>
                    구글로 로그인
                  </Button>
                )}
                {error && <p className="text-sm text-destructive">{error}</p>}
              </>
            )}
          </div>
        </div>
      </div>
    </AuthStage>
  );
}
