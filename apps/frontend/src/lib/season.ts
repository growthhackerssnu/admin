import { useSyncExternalStore } from "react";

// 계절 테마: 12월 1~26일엔 <html data-season="christmas">(design-system/christmas.css + components/season).
// 사이드바 아래 눈송이 버튼으로 이 브라우저에서 끄고 켤 수 있다(localStorage "gh-season" = "off").
// 확인용으로 "christmas"를 넣으면 날짜와 상관없이 켜진다.
const KEY = "gh-season";
const EVENT = "gh-season-change";

export function seasonFor(now: Date): "christmas" | null {
  return now.getMonth() === 11 && now.getDate() <= 26 ? "christmas" : null;
}

function saved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** 크리스마스 테마를 고를 수 있는 때인지(버튼을 보일지). */
export const christmasAvailable = () => saved() === "christmas" || seasonFor(new Date()) === "christmas";
const christmasOn = () => christmasAvailable() && saved() !== "off";

function apply() {
  if (typeof document === "undefined") return;
  if (christmasOn()) document.documentElement.dataset.season = "christmas";
  else delete document.documentElement.dataset.season;
}

export function setChristmas(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
  } catch {
    return;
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
  return () => {
    window.removeEventListener(EVENT, handle);
    window.removeEventListener("storage", handle);
  };
}

export function useChristmas() {
  const on = useSyncExternalStore(subscribe, christmasOn, () => false);
  return { available: christmasAvailable(), on, setOn: setChristmas };
}

// 첫 렌더 전에 적용한다.
apply();
