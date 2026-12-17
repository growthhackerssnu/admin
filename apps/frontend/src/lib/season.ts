import { useEffect, useSyncExternalStore } from "react";
import { cachedBirthdayPeople, loadBirthdayPeople, reloadBirthdayPeople, type BirthdayPerson } from "@/components/ui/birthday-hat";
import { applyThemeFavicon } from "./favicon";
import { reportPref } from "./prefSync";

// 화면 테마(장식): <html data-season="...">. 색은 design-system/season.css·christmas.css, 장식은 components/season.
// 우선순위: 생일 > 명절 > 계절.
//   생일: 오늘(한국 시간) 생일인 회원이 있으면 모두에게 그 사람 테마가 켜진다.
//   명절: 설(음력 1/1)·추석(음력 8/15)·광복절(8/15) 당일에만 저절로 켜진다.
//   계절: 봄 3/1·여름 6/1·가을 9/1·겨울(크리스마스) 12/1에 한 번 켜지고, 고르면 그 계절 끝까지 이어진다.
//         크리스마스는 12/1~12/26 내내 켜지고 12/26이 지나면 꺼진다.
// 사이드바 아래 테마 버튼에서 아무 때나 고르거나 끌 수 있다. 고른 값은 계정에 두고(lib/accountPrefs.ts),
// 이 브라우저 localStorage "gh-deco"에 캐시한다("gh-theme"은 라이트·다크 설정이라 겹치면 안 된다).
// 고른 값은 그 계절이 끝날 때까지 간다. 생일·명절 당일엔 그날 직접 고른 게 아니면 생일·명절이 먼저다.
export type ThemeId = "spring" | "summer" | "autumn" | "christmas" | "seollal" | "chuseok" | "liberation" | "birthday";
export type Choice = { theme: ThemeId | "off"; on: string };

export const THEME_LABEL: Record<ThemeId, string> = {
  spring: "봄",
  summer: "여름",
  autumn: "가을",
  christmas: "크리스마스",
  seollal: "설날",
  chuseok: "추석",
  liberation: "광복절",
  birthday: "생일",
};

const KEY = "gh-deco";
const EVENT = "gh-deco-change";

/** 한국 시간 날짜 "YYYY-MM-DD". */
export const kstDate = (now = new Date()) => new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);

const lunar = (() => {
  try {
    return new Intl.DateTimeFormat("en-u-ca-dangi", { month: "numeric", day: "numeric", timeZone: "UTC" });
  } catch {
    return null;
  }
})();

/** 그날이 명절이면 그 테마. 음력은 브라우저 달력(dangi)으로 계산한다(윤달은 "6bis"처럼 나와 걸리지 않는다). */
export function holidayOf(date: string): ThemeId | null {
  if (date.slice(5) === "08-15") return "liberation";
  if (!lunar) return null;
  const parts = lunar.formatToParts(new Date(`${date}T12:00:00Z`));
  const md = `${parts.find((p) => p.type === "month")?.value}/${parts.find((p) => p.type === "day")?.value}`;
  return md === "1/1" ? "seollal" : md === "8/15" ? "chuseok" : null;
}

/** 그날이 속한 계절 테마와 그 끝 날. 12/27~2월은 겨울 테마가 없다(크리스마스는 12/26까지). */
export function seasonOf(date: string): { theme: ThemeId; start: string; end: string } | null {
  const y = date.slice(0, 4);
  const m = Number(date.slice(5, 7));
  if (m >= 3 && m <= 5) return { theme: "spring", start: `${y}-03-01`, end: `${y}-05-31` };
  if (m >= 6 && m <= 8) return { theme: "summer", start: `${y}-06-01`, end: `${y}-08-31` };
  if (m >= 9 && m <= 11) return { theme: "autumn", start: `${y}-09-01`, end: `${y}-11-30` };
  if (m === 12 && date <= `${y}-12-26`) return { theme: "christmas", start: `${y}-12-01`, end: `${y}-12-26` };
  return null;
}

/** 고른 값이 끝나는 날: 다음 계절이 시작하기 전날(3/1·6/1·9/1·12/1 중 다음 것의 전날, 12월에 고른 건 2월 말). */
export function choiceEnd(on: string): string {
  const y = Number(on.slice(0, 4));
  const next = [`${y}-03-01`, `${y}-06-01`, `${y}-09-01`, `${y}-12-01`, `${y + 1}-03-01`].find((d) => d > on)!;
  const day = new Date(`${next}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** 오늘 켜질 테마(순수 함수, 테스트 대상). */
export function resolveTheme(today: string, choice: Choice | null, birthday: boolean): ThemeId | null {
  const special: ThemeId | null = birthday ? "birthday" : holidayOf(today);
  if (special && choice?.on !== today) return special;
  // 생일 테마를 골라 뒀어도 오늘 생일인 사람이 없으면(마스터가 지정을 풀었을 때 등) 없는 것으로 본다.
  if (choice && today <= choiceEnd(choice.on) && !(choice.theme === "birthday" && !birthday)) {
    if (choice.theme === "off") return null;
    // 크리스마스는 12/26이 지나면 고른 것도 끝난다.
    if (choice.theme === "christmas" && seasonOf(today)?.theme !== "christmas") return null;
    return choice.theme;
  }
  const season = seasonOf(today);
  if (!season) return null;
  return season.theme === "christmas" || today === season.start ? season.theme : null;
}

/** 테마 메뉴에 보일 것: 봄·여름·가을, 크리스마스(12/1~12/26만), 명절 셋. 생일은 그날 저절로 켜지고 메뉴엔 없다
 *  (끄기로 끌 수 있고, 아무나의 생일을 켜는 건 마스터의 생일 지정 아이콘). */
export function themeOptions(today: string): ThemeId[] {
  return [
    "spring",
    "summer",
    "autumn",
    ...(seasonOf(today)?.theme === "christmas" ? (["christmas"] as const) : []),
    "seollal",
    "chuseok",
    "liberation",
  ];
}

// 마스터가 특정 회원으로 볼 때 그 사람 값(lib/accountPrefs.ts). 이 화면에만 쓰고 저장하지 않는다.
let override: { choice: Choice | null; seen: ThemeId[] } | null = null;

function savedChoice(): Choice | null {
  if (override) return override.choice;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Choice) : null;
  } catch {
    return null;
  }
}

// 오늘 생일인 사람(서버에서 한 번 받는다). 이 브라우저에 오늘 받아 둔 목록이 있으면 그걸로 먼저 그린다.
// 둘 다 없으면(그날 처음 열 때) 받을 때까지 테마를 미룬다 — 크리스마스가 잠깐 보였다가 생일로 바뀌지 않게.
const cached = typeof window !== "undefined" ? cachedBirthdayPeople() : null;
let people: BirthdayPerson[] = cached ?? [];
let peopleKnown = cached !== null;
let snapshot: { theme: ThemeId | null; people: BirthdayPerson[] } = { theme: null, people };

// 이 계정에서 한 번이라도 켜진 테마(저절로든 골라서든). 메뉴엔 이것만 보인다(마스터는 전부).
const SEEN_KEY = "gh-deco-seen";
function seenThemes(): ThemeId[] {
  if (override) return override.seen;
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as ThemeId[];
  } catch {
    return [];
  }
}
function markSeen(theme: ThemeId) {
  const seen = seenThemes();
  if (seen.includes(theme)) return;
  if (override) {
    override = { ...override, seen: [...seen, theme] };
    return;
  }
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, theme]));
  } catch {
    // 저장이 막혀도 테마는 그대로 켜진다.
  }
  reportPref({ decoSeen: [...seen, theme] });
}

/** 이 브라우저에 캐시된 고른 테마와 켜졌던 테마(계정으로 처음 옮겨 담을 때). */
export function getDecoState(): { choice: Choice | null; seen: ThemeId[] } {
  return { choice: savedChoice(), seen: seenThemes() };
}

/** 계정에서 받은 값을 적용한다(다시 보내지 않는다). */
export function applyRemoteDeco(choice: { theme: string; on: string } | null, seen: string[]) {
  try {
    if (choice) localStorage.setItem(KEY, JSON.stringify(choice));
    else localStorage.removeItem(KEY);
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  } catch {
    return;
  }
  notify();
}

/** 특정 회원으로 보는 동안 그 사람 값을 쓴다(null이면 내 값으로). localStorage·계정에 남기지 않는다. */
export function setDecoOverride(state: { choice: { theme: string; on: string } | null; seen: string[] } | null) {
  override = state ? { choice: state.choice as Choice | null, seen: state.seen as ThemeId[] } : null;
  notify();
}

/** 생일자를 아직 모르면: 오늘 직접 고른 테마만 켜고, 나머지는 받을 때까지 미룬다. */
function currentTheme(): ThemeId | null {
  const today = kstDate();
  const choice = savedChoice();
  if (peopleKnown) return resolveTheme(today, choice, people.length > 0);
  if (choice?.on === today && choice.theme !== "birthday") return choice.theme === "off" ? null : choice.theme;
  return null;
}

function compute() {
  const theme = currentTheme();
  if (theme) markSeen(theme);
  if (theme !== snapshot.theme || people !== snapshot.people) {
    // 탭 아이콘도 테마 색으로(lib/favicon.ts). data-season을 바꾼 뒤 색을 읽어야 해서 다음 틱에.
    if (theme !== snapshot.theme && typeof document !== "undefined") setTimeout(() => void applyThemeFavicon(theme), 0);
    snapshot = { theme, people };
  }
  if (typeof document !== "undefined") {
    if (theme) document.documentElement.dataset.season = theme;
    else delete document.documentElement.dataset.season;
  }
  return snapshot;
}

function notify() {
  compute();
  window.dispatchEvent(new Event(EVENT));
}

export function chooseTheme(theme: ThemeId | "off") {
  const choice = { theme, on: kstDate() } satisfies Choice;
  if (override) {
    // 남의 화면을 보는 중: 이 화면에서만 바뀐다.
    override = { ...override, choice };
    return notify();
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // 저장이 막힌 브라우저면 이번 화면에서만 바뀌지 않는다.
  }
  reportPref({ deco: choice });
  notify();
}

function subscribe(onChange: () => void) {
  const handle = () => {
    compute();
    onChange();
  };
  window.addEventListener(EVENT, handle);
  window.addEventListener("storage", handle);
  return () => {
    window.removeEventListener(EVENT, handle);
    window.removeEventListener("storage", handle);
  };
}

/** 생일인 사람을 다시 받는다(마스터가 누군가의 생일 테마를 켜거나 끈 뒤). */
export async function refreshBirthdays() {
  people = await reloadBirthdayPeople();
  peopleKnown = true;
  notify();
}

/** 지금 켜진 테마와 생일인 사람, 메뉴에 보일 테마. */
export function useSeason() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  useEffect(() => {
    void loadBirthdayPeople().then((list) => {
      if (list !== people || !peopleKnown) {
        people = list;
        peopleKnown = true;
        notify();
      }
    });
  }, []);
  return {
    theme: state.theme,
    people: state.people,
    // 메뉴: 써 본 테마만. 마스터는 allOptions로 전부.
    options: themeOptions(kstDate()).filter((id) => seenThemes().includes(id)),
    allOptions: themeOptions(kstDate()),
    choose: chooseTheme,
  };
}

// 자정(한국 시간)이 지나면 생일인 사람을 다시 받고 테마를 다시 고른다. 화면을 켜 둔 채 자정을 넘겨도
// 생일·명절 테마가 저절로 켜지게. 휴대폰은 백그라운드에서 타이머가 멈추니 화면으로 돌아올 때도 날짜를 본다.
let day = kstDate();
function checkDay() {
  const today = kstDate();
  if (today === day) return;
  day = today;
  void refreshBirthdays();
}
function scheduleMidnight() {
  const now = Date.now();
  const kstNow = now + 9 * 3_600_000;
  const next = Math.ceil((kstNow + 1) / 86_400_000) * 86_400_000 - 9 * 3_600_000;
  // 서버 시계와 몇 초 어긋나도 새 날짜로 받게 자정 5초 뒤에.
  setTimeout(() => {
    checkDay();
    scheduleMidnight();
  }, next - now + 5_000);
}
if (typeof window !== "undefined") {
  scheduleMidnight();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && checkDay());
  window.addEventListener("focus", checkDay);
  window.addEventListener("pageshow", checkDay);
}

// 첫 렌더 전에 적용한다.
compute();
