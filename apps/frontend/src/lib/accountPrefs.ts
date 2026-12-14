import { supabase } from "./supabase";
import { setPrefSink, type PrefPatch } from "./prefSync";
import { applyRemoteTheme, getThemePreference, hasSavedTheme } from "./theme";
import { applyRemoteDeco, getDecoState } from "./season";

// 라이트·다크와 장식 테마를 계정에 둔다(GET/PATCH /api/v1/me/preferences, core.member_preferences).
// 폰과 컴퓨터에서 같게 보이도록. 이 브라우저의 localStorage는 첫 화면이 번쩍이지 않게 하는 캐시로만 쓴다.
// 로그인하면 계정 값으로 덮고, 계정에 아직 없는 값은 이 브라우저 값을 올린다(처음 한 번 옮겨 담기).
// "다른 권한으로 보기" 중에도 진짜 내 계정 설정이다(X-View-As: off).
const BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ENDPOINT = `${BASE}/api/v1/me/preferences`;

let token: string | null = null;
let loadedFor: string | null = null;
let pending: PrefPatch = {};
let timer: ReturnType<typeof setTimeout> | undefined;

async function call(method: "GET" | "PATCH", body?: PrefPatch): Promise<PrefPatch | null> {
  if (!token) return null;
  try {
    const res = await fetch(ENDPOINT, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-View-As": "off" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return (json?.data ?? null) as PrefPatch | null;
  } catch {
    return null; // 못 보내도 이 브라우저에는 적용돼 있다.
  }
}

function flush() {
  timer = undefined;
  const body = pending;
  pending = {};
  if (Object.keys(body).length > 0) void call("PATCH", body);
}

function queue(patch: PrefPatch) {
  pending = { ...pending, ...patch };
  if (!token) return; // 로그인하면 load가 보낸다.
  clearTimeout(timer);
  timer = setTimeout(flush, 400);
}

/** 계정 값과 이 브라우저 값을 맞춘다. 계정 값이 이긴다. */
async function load(userId: string) {
  if (loadedFor === userId) return;
  loadedFor = userId;
  const remote = await call("GET");
  if (!remote) {
    loadedFor = null; // 다음 로그인 이벤트 때 다시 시도
    return;
  }
  const local = getDecoState();
  const upload: PrefPatch = {};

  if (remote.theme) applyRemoteTheme(remote.theme);
  else if (hasSavedTheme()) upload.theme = getThemePreference();

  const seen = [...new Set([...(remote.decoSeen ?? []), ...local.seen])];
  if (seen.length > (remote.decoSeen ?? []).length) upload.decoSeen = seen;
  if (remote.deco !== undefined) applyRemoteDeco(remote.deco, seen);
  else {
    applyRemoteDeco(local.choice, seen);
    if (local.choice) upload.deco = local.choice;
  }

  if (Object.keys(upload).length > 0) queue(upload);
}

/** 앱 시작 때 한 번. */
export function installAccountPrefs() {
  setPrefSink(queue);
  const onSession = (session: { access_token: string; user: { id: string } } | null) => {
    token = session?.access_token ?? null;
    if (session) void load(session.user.id);
    else loadedFor = null;
  };
  void supabase.auth.getSession().then(({ data }) => onSession(data.session));
  supabase.auth.onAuthStateChange((_event, session) => onSession(session));
}
