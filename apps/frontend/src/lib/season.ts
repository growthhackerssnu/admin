// 계절 테마: 12월 1~26일엔 <html data-season="christmas">(design-system/christmas.css).
// 확인용으로 localStorage "gh-season"에 "christmas"나 "off"를 넣으면 날짜와 상관없이 따른다.
export function seasonFor(now: Date): "christmas" | null {
  return now.getMonth() === 11 && now.getDate() <= 26 ? "christmas" : null;
}

function override(): string | null {
  try {
    return localStorage.getItem("gh-season");
  } catch {
    return null;
  }
}

const forced = override();
export const season = forced === "off" ? null : forced === "christmas" ? "christmas" : seasonFor(new Date());
if (season && typeof document !== "undefined") document.documentElement.dataset.season = season;
