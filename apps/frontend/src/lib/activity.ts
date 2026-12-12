import { APP_LABEL, APP_PATH, type AppKey } from "@dhbot/ui-shell";
import { supabase } from "./supabase";
import { getViewAs } from "./viewAs";

// 회원 활동 기록: 페이지 조회와 성공한 저장·제출·삭제 요청을 모아 10초마다 POST /api/v1/me/events로 보낸다.
// 마스터가 회원 관리에서 본다(백엔드 portal/lib/memberEvents.ts). "다른 권한으로 보기" 중에는 쌓지 않는다.
type ActivityEvent = { type: "page_view" | "action"; path: string; label?: string; at: string };

const BASE = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ENDPOINT = `${BASE}/api/v1/me/events`;
const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
let queue: ActivityEvent[] = [];
let lastPage = "";
// 로그인 토큰을 미리 들고 있는다 — 탭을 닫을 때(pagehide) await 없이 바로 보내야 기록이 남는다.
let token: string | null = null;
let tokenKnown = false;
// 이 탭의 첫 조회는 바로 보낸다 — 몇 초 보고 닫아도 접속 기록이 남게(2026-12-08, 4초 방문이 통째로 빠졌다).
let sentFirst = false;
// 자동 저장처럼 같은 요청이 잇달아 오면 1분에 한 번만 남긴다.
let lastAction = { label: "", time: 0 };

function push(event: Omit<ActivityEvent, "at">) {
  if (getViewAs()) return;
  queue.push({ ...event, at: new Date().toISOString() });
  if (queue.length >= 50 || (!sentFirst && token)) flush();
}

export function trackPageView(path: string) {
  if (path === lastPage) return;
  lastPage = path;
  push({ type: "page_view", path });
}

function flush(keepalive = false) {
  if (queue.length === 0) return;
  if (!tokenKnown) return; // 첫 조회는 토큰을 읽을 때까지 들고 있는다.
  if (!token) {
    queue = []; // 로그인 전 화면은 버린다.
    return;
  }
  sentFirst = true;
  const events = queue.splice(0, 50);
  void fetch(ENDPOINT, {
    method: "POST",
    keepalive,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ events }),
  }).catch(() => undefined); // 기록은 잃어도 화면은 멈추지 않는다.
}

// 앱 시작 때 한 번(installViewAsHeader 다음). 우리 API로 가는 쓰기 요청이 성공하면 "동작"으로 남긴다.
export function installActivityTracking() {
  void supabase.auth.getSession().then(({ data }) => {
    token = data.session?.access_token ?? null;
    tokenKnown = true;
    flush();
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    token = session?.access_token ?? null;
    tokenKnown = true;
  });
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await original(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (res.ok && WRITE.has(method) && url.startsWith(BASE) && !url.startsWith(ENDPOINT)) {
      const label = `${method} ${url.slice(BASE.length).split("?")[0]}`;
      if (label !== lastAction.label || Date.now() - lastAction.time > 60_000) {
        lastAction = { label, time: Date.now() };
        push({ type: "action", path: location.pathname + location.search, label });
      }
    }
    return res;
  };
  setInterval(() => flush(), 10_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", () => flush(true));
}

// 페이지 주소 → 사이드바 이름(가장 길게 맞는 앱). 못 찾으면 null.
export function pageLabel(path: string): string | null {
  let best: { label: string; len: number } | null = null;
  for (const key of Object.keys(APP_PATH) as AppKey[]) {
    const base = APP_PATH[key].split("?")[0]!;
    if ((path === base || path.startsWith(`${base}/`) || path.startsWith(`${base}?`)) && (!best || base.length > best.len)) {
      best = { label: APP_LABEL[key], len: base.length };
    }
  }
  return best?.label ?? null;
}

// 최신순 기록을 접속(세션) 단위로 묶는다. 30분 넘게 비면 새 세션 — 이벤트에 세션 id가 없어서 공백으로 가른다.
export const SESSION_GAP_MS = 30 * 60_000;
export function splitSessions<T extends { at: string }>(items: T[]): T[][] {
  const sessions: T[][] = [];
  for (const item of items) {
    const last = sessions.at(-1);
    const prev = last?.at(-1);
    if (last && prev && Date.parse(prev.at) - Date.parse(item.at) <= SESSION_GAP_MS) last.push(item);
    else sessions.push([item]);
  }
  return sessions;
}
