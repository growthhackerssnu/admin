import { createClient } from "@supabase/supabase-js";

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

// 다른 구글 계정으로 다시 로그인. 이 브라우저의 세션만 끊고(다른 기기 로그인은 그대로) 구글 계정 선택 화면으로 보낸다.
export async function switchAccount() {
  await supabase.auth.signOut({ scope: "local" });
  await signInWithGoogle();
}

export async function signOut() {
  await supabase.auth.signOut();
}
