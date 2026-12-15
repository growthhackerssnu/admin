// 휴대폰 맨 위 상태 표시줄 색을 지금 화면 바탕색에 맞춘다.
// iOS 26 사파리·홈 화면 앱은 상태 표시줄 색을 페이지(html·body) 바탕에서 뽑는데, 화면을 옮겨도(앱 고르기 → NUT)
// 처음 뽑은 색을 그대로 두는 일이 있다. 그래서 첫 화면(앱 고르기)의 테마 무대색(크리스마스 초록 등)이
// 다른 화면에서도 남았다. 테마·라이트/다크·화면이 바뀔 때마다 html 바탕과 theme-color를 body 바탕색으로 다시 건다.
let frame = 0;
let last = "";

function meta(): HTMLMetaElement {
  let el = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!el) {
    el = document.createElement("meta");
    el.name = "theme-color";
    document.head.appendChild(el);
  }
  return el;
}

function sync() {
  frame = 0;
  const color = getComputedStyle(document.body).backgroundColor;
  if (!color || color === last || color === "rgba(0, 0, 0, 0)") return;
  last = color;
  document.documentElement.style.backgroundColor = color;
  meta().content = color;
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(sync);
}

export function installStatusBarColor() {
  if (typeof document === "undefined") return;
  // 테마(data-season·data-theme), body 클래스(첫 화면), 화면 내용(:has(.auth-stage-vivid))이 바뀌면 다시 맞춘다.
  const attrs = new MutationObserver(schedule);
  const opts = { attributes: true, attributeFilter: ["data-season", "data-theme", "class"] };
  attrs.observe(document.documentElement, opts);
  attrs.observe(document.body, opts);
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  schedule();
}
