import { supabase } from "./supabase";
import { setPrefSink, type PrefPatch } from "./prefSync";
import { applyRemoteTheme, getThemePreference, hasSavedTheme, setThemeOverride } from "./theme";
import { applyRemoteDeco, getDecoState, setDecoOverride } from "./season";
import { getViewAs, getViewAsPrefs, setViewAsPrefs } from "./viewAs";

// 라이트·다크와 장식 테마를 계정에 둔다(GET/PATCH /api/v1/me/preferences, core.member_preferences).
// 폰과 컴퓨터에서 같게 보이도록. 이 브라우저의 localStorage는 첫 화면이 번쩍이지 않게 하는 캐시로만 쓴다.
// 로그인하면 계정 값으로 덮고, 계정에 아직 없는 값은 이 브라우저 값을 올린다(처음 한 번 옮겨 담기).
// 다른 권한(role·직책)으로 볼 때는 진짜 내 계정 설정이다(X-View-As: off).
// 마스터가 특정 회원으로 볼 때("member:<id>")는 그 회원 설정을 읽어 이 화면에만 적용한다(그 사람이 보는 그대로).
// 그동안 바꾼 값은 어디에도 저장하지 않는다: 그 회원 계정에도, 내 계정·이 브라우저 캐시에도.
const BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ENDPOINT = `${BASE}/api/v1/me/preferences`;

let token: string | null = null;
let loadedFor: string | null = null;
let pending: PrefPatch = {};
let timer: ReturnType<typeof setTimeout> | undefined;

/** 특정 회원으로 보는 중이면 그 값("member:<id>"). */
function viewingMember(): string | null {
  const viewAs = getViewAs();
  return viewAs?.startsWith("member:") ? viewAs : null;
}

async function call(method: "GET" | "PATCH", body?: PrefPatch): Promise<PrefPatch | null> {
  if (!token) return null;
  const as = viewingMember();
  if (as && method !== "GET") return null; // 남의 설정은 바꾸지 않는다(서버도 막는다).
  try {
    const res = await fetch(ENDPOINT, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-View-As": as ?? "off" },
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
  if (viewingMember()) return;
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
  if (viewingMember()) {
    applyMemberPrefs(remote);
    setViewAsPrefs(remote);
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

/** 보는 회원 설정을 이 화면에만 적용한다. 그 사람이 아직 안 골랐으면 처음 상태(시스템 설정, 장식 고른 것 없음). */
function applyMemberPrefs(prefs: PrefPatch) {
  setThemeOverride(prefs.theme ?? "system");
  setDecoOverride({ choice: prefs.deco ?? null, seen: prefs.decoSeen ?? [] });
}

/** 앱 시작 때 한 번(첫 렌더 전). */
export function installAccountPrefs() {
  setPrefSink(queue);
  // 특정 회원으로 보는 중이면 지난번에 받아 둔 그 사람 값을 먼저 깐다(내 설정이 번쩍이지 않게). 계정 값은 load가 받아 덮는다.
  if (viewingMember()) applyMemberPrefs(getViewAsPrefs<PrefPatch>() ?? {});
  const onSession = (session: { access_token: string; user: { id: string } } | null) => {
    token = session?.access_token ?? null;
    if (session) void load(session.user.id);
    else loadedFor = null;
  };
  void supabase.auth.getSession().then(({ data }) => onSession(data.session));
  supabase.auth.onAuthStateChange((_event, session) => onSession(session));
}
