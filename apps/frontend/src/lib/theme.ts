import { useSyncExternalStore } from "react";

// 화면 테마(라이트/다크/시스템). 고른 값은 이 브라우저 localStorage에 두고,
// 실제 적용은 <html data-theme="light|dark">로 한다(design-system/tokens.css가 이 값으로 색을 바꾼다).
export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

const KEY = "gh-theme";
const EVENT = "gh-theme-change";
const media =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : undefined;

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

// localStorage를 못 쓰는 브라우저(사생활 보호 모드 등)에서는 이번 화면에만 기억한다.
let memory: ThemePreference = "system";

export function getThemePreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(KEY);
    return isPreference(saved) ? saved : memory;
  } catch {
    return memory;
  }
}

export function resolveTheme(
  preference = getThemePreference(),
): ResolvedTheme {
  if (preference !== "system") return preference;
  return media?.matches ? "dark" : "light";
}

function apply() {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolveTheme();
}

export function setThemePreference(preference: string) {
  if (!isPreference(preference)) return;
  memory = preference;
  try {
    localStorage.setItem(KEY, preference);
  } catch {
    // 저장이 막혀도 memory로 이번 화면에는 적용된다.
  }
  apply();
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(onChange: () => void) {
  const handle = () => {
    apply();
    onChange();
  };
  window.addEventListener(EVENT, handle);
  window.addEventListener("storage", handle);
  media?.addEventListener("change", handle);
  return () => {
    window.removeEventListener(EVENT, handle);
    window.removeEventListener("storage", handle);
    media?.removeEventListener("change", handle);
  };
}

const snapshot = () => {
  const preference = getThemePreference();
  return `${preference}:${resolveTheme(preference)}`;
};

/** 지금 테마와 바꾸는 함수. 다른 탭·OS 설정이 바뀌어도 따라간다. */
export function useTheme() {
  const [preference, resolved] = useSyncExternalStore(
    subscribe,
    snapshot,
    () => "system:light",
  ).split(":") as [ThemePreference, ResolvedTheme];
  return { preference, resolved, setPreference: setThemePreference };
}

// 모듈을 불러오는 순간(첫 렌더 전) 적용해서 밝은 화면이 번쩍이지 않게 한다.
apply();

// ⌘⇧L(Windows는 Ctrl+Shift+L): 라이트 ↔ 다크. 사이드바 테마 버튼과 같다. 한글 입력 중에도 되게 글자 대신 키 자리(code)로 본다.
if (typeof window !== "undefined")
  window.addEventListener("keydown", (event) => {
    if (event.code !== "KeyL" || !event.shiftKey || !(event.metaKey || event.ctrlKey) || event.altKey) return;
    event.preventDefault();
    setThemePreference(resolveTheme() === "dark" ? "light" : "dark");
  });
