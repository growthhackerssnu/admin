import { useSyncExternalStore } from "react";
import { reportPref } from "./prefSync";

// 화면 테마(라이트/다크/시스템). 고른 값은 계정에 두고(lib/accountPrefs.ts) 이 브라우저 localStorage에도 캐시해 둔다.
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
// 마스터가 특정 회원으로 볼 때 그 사람 값(lib/accountPrefs.ts). 이 화면에만 쓰고 저장하지 않는다.
let override: ThemePreference | null = null;

export function getThemePreference(): ThemePreference {
  if (override) return override;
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

/** 이 브라우저에 직접 고른 값이 있는지(계정으로 처음 옮겨 담을 때). */
export function hasSavedTheme(): boolean {
  try {
    return isPreference(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

export function setThemePreference(preference: string) {
  if (!isPreference(preference)) return;
  if (override) return setThemeOverride(preference); // 남의 화면을 보는 중: 이 화면에서만 바뀐다.
  store(preference);
  reportPref({ theme: preference });
}

/** 계정에서 받은 값을 적용한다(다시 보내지 않는다). */
export function applyRemoteTheme(preference: string) {
  if (!isPreference(preference) || preference === getThemePreference()) return;
  store(preference);
}

/** 특정 회원으로 보는 동안 그 사람 값을 쓴다(null이면 내 값으로). localStorage·계정에 남기지 않는다. */
export function setThemeOverride(preference: string | null) {
  override = isPreference(preference) ? preference : null;
  apply();
  window.dispatchEvent(new Event(EVENT));
}

function store(preference: ThemePreference) {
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
