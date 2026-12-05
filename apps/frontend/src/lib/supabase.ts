import { createClient } from "@supabase/supabase-js";
import { clearViewAs, syncViewAsOwner } from "./viewAs";

// 앱 전체가 쓰는 Supabase 클라이언트 하나. 세션은 이 origin의 localStorage에
// 저장되므로 /, /dh, /hr, /nut 어디서나 같은 로그인 상태다.
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);

export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    // select_account: 구글이 늘 계정 고르는 화면을 띄운다 — 브라우저에 마지막으로 쓴 계정으로
    // 말없이 들어가지 않게(다른 계정으로 바꿔 들어오려는 사람도 같은 길을 쓴다).
    options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } },
  });
  if (error) throw error;
}

// ---- 이 브라우저에서 로그인했던 계정 기억하기(계정 바로 전환) ----
// Supabase는 한 번에 세션 하나만 들고 있어서, 로그인했던 계정마다 마지막 refresh token을 따로 적어 둔다.
// 기본 세션도 같은 localStorage에 refresh token을 두므로 노출 범위는 그대로다. 로그아웃한 계정은 지운다.
export type SavedAccount = { userId: string; email: string; name: string; refreshToken: string };
const SAVED_KEY = "gh-saved-accounts";

export function savedAccounts(): SavedAccount[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((a) => a && a.userId && a.refreshToken) : [];
  } catch {
    return [];
  }
}
function writeSaved(list: SavedAccount[]) {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(list));
  } catch {
    /* 저장 못 해도 로그인은 그대로 된다 */
  }
}
function forget(userId: string) {
  writeSaved(savedAccounts().filter((a) => a.userId !== userId));
}

// 토큰이 갱신될 때마다(refresh token이 바뀐다) 기억해 둔 값을 최신으로 맞춘다.
supabase.auth.onAuthStateChange((_event, session) => {
  // 다른 권한으로 보기는 켠 계정에만 붙어 있다 — 계정이 바뀌면 끄고 새 권한으로 다시 읽는다.
  if (syncViewAsOwner(session?.user.id ?? null) && session?.user) window.location.reload();
  if (!session?.user || !session.refresh_token) return;
  const meta = session.user.user_metadata as { full_name?: string; name?: string };
  const email = session.user.email ?? "";
  const entry: SavedAccount = {
    userId: session.user.id,
    email,
    name: meta.full_name ?? meta.name ?? email,
    refreshToken: session.refresh_token,
  };
  writeSaved([entry, ...savedAccounts().filter((a) => a.userId !== entry.userId)].slice(0, 8));
});

// 기억해 둔 계정으로 바로 전환. 토큰이 만료·폐기됐으면 그 계정을 지우고 구글 로그인으로 보낸다.
export async function switchToSaved(userId: string) {
  const target = savedAccounts().find((a) => a.userId === userId);
  if (!target) return signInWithGoogle();
  clearViewAs();
  const { error } = await supabase.auth.refreshSession({ refresh_token: target.refreshToken });
  if (error) {
    forget(userId);
    return signInWithGoogle();
  }
  window.location.reload();
}

// 다른 구글 계정으로 로그인(계정 추가). 지금 계정을 로그아웃하지 않는다 — 로그아웃하면 그 세션의 refresh token이
// 서버에서 폐기돼 나중에 다시 바로 전환할 수 없다. 새 로그인이 끝나면 새 세션이 지금 세션 자리를 대신한다.
export async function switchAccount() {
  clearViewAs();
  await signInWithGoogle();
}

// 로그아웃한 계정은 기억 목록에서도 지운다. scope "local": 이 브라우저만 로그아웃한다.
// 기본값(global)은 그 계정의 모든 기기 세션을 폐기해서, 폰에서 로그아웃하면 노트북도 풀렸다.
export async function signOut() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user) forget(data.session.user.id);
  clearViewAs();
  await supabase.auth.signOut({ scope: "local" });
}
