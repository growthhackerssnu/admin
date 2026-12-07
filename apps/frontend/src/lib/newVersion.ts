// 열어 둔 탭이 옛 배포 코드로 계속 도는 것을 막는다. 5분마다(그리고 탭으로 돌아올 때) index.html을 다시 받아
// 메인 스크립트 파일 이름이 바뀌었는지 본다. 바뀌었으면 다음 화면 이동 때 새로고침한다 — 입력 중인 화면은 건드리지 않는다.
// 오래(10분 넘게) 다른 탭에 있다 돌아왔을 때도 새로고침한다.
const SCRIPT = /\/assets\/index-[\w-]+\.js/;
let stale = false;
let lastCheck = 0;
let hiddenAt = 0;

function currentScript() {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return el?.src.match(SCRIPT)?.[0] ?? null;
}

export function scriptChanged(current: string | null, html: string) {
  const latest = html.match(SCRIPT)?.[0];
  return Boolean(current && latest && latest !== current);
}

async function check() {
  if (stale || Date.now() - lastCheck < 60_000) return;
  lastCheck = Date.now();
  const current = currentScript();
  if (!current) return; // 개발 서버
  try {
    const res = await fetch("/index.html", { cache: "no-store" });
    if (res.ok) stale = scriptChanged(current, await res.text());
  } catch {
    /* 오프라인이면 다음에 */
  }
}

// 화면 경로가 바뀔 때 부른다.
export function reloadIfNewVersion() {
  if (stale) window.location.reload();
  return stale;
}

export function installNewVersionCheck() {
  setInterval(() => void check(), 5 * 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    const away = hiddenAt && Date.now() - hiddenAt > 10 * 60_000;
    void check().then(() => {
      if (away) reloadIfNewVersion();
    });
  });
}
