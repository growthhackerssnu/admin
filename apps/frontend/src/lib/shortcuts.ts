import { resolveTheme, setThemePreference } from "./theme";

/**
 * 앱 전체 키보드 단축키. 화면 코드를 하나하나 고치지 않고 지금 보이는 화면에서 대상을 찾는다.
 * ⌘K(찾기 창)는 components/ui/command-palette.tsx, ⌘B(사이드바)는 components/ui/sidebar.tsx에 있다.
 * 한글 입력 중에는 event.key가 "ㅣ" 같은 글자라서 키 자리(event.code)로 본다.
 *
 *   ⌘⇧L  라이트 ↔ 다크
 *   /     화면의 검색칸으로
 *   ⌘S    입력칸·창 안에서 쓰는 중이면 그곳의 "저장" 버튼, 아니면 사이드바 접기/펴기(⌘B와 같다)
 *   J / K 검토 목록(data-nav-row)에서 다음 / 이전
 */

/** components/ui/sidebar.tsx가 듣는다. */
export const TOGGLE_SIDEBAR = "app:toggle-sidebar";

const visible = (el: Element) => (el as HTMLElement).offsetParent !== null && !el.closest("[hidden], [inert]");
const typing = (el: Element | null) =>
  !!el && (el.matches("input, textarea, select, [contenteditable=''], [contenteditable='true']") || !!el.closest("[contenteditable='true']"));
/** 열린 창(모달·시트)이 있으면 그 안만 본다. 맨 위(나중에 열린) 창. */
const topDialog = () => [...document.querySelectorAll("[role='dialog'], [role='alertdialog']")].filter(visible).at(-1) ?? null;

const SEARCH = "input[type='search'], input[placeholder*='검색'], input[placeholder*='찾기'], input[aria-label*='검색']";
function focusSearch() {
  if (topDialog()) return false;
  const input = [...document.querySelectorAll<HTMLInputElement>(SEARCH)].find((el) => visible(el) && !el.disabled);
  if (!input) return false;
  input.focus();
  input.select();
  return true;
}

// "저장", "관계자 저장"처럼 저장으로 끝나는 버튼.
const isSave = (el: HTMLButtonElement) => /(^|\s)저장$/.test(el.textContent?.trim() ?? "") && !el.disabled && visible(el);
const saveButtons = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>("button")].filter(isSave);
/** 커서가 있는 곳에서 바깥으로 넓혀 가며 저장 버튼이 하나뿐인 가장 가까운 묶음을 찾는다. 여럿이라 고를 수 없으면 누르지 않는다. */
function clickSave() {
  const root: ParentNode = topDialog() ?? document;
  for (let el = document.activeElement?.parentElement; el && el !== document.body; el = el.parentElement) {
    if (root !== document && !root.contains(el)) break;
    const found = saveButtons(el);
    if (found.length === 1) return found[0]!.click();
    if (found.length > 1) return;
  }
  const all = saveButtons(root);
  if (all.length === 1) all[0]!.click();
}

function moveRow(step: 1 | -1) {
  const rows = [...document.querySelectorAll<HTMLElement>("[data-nav-row]")].filter(visible);
  if (!rows.length) return false;
  const current = rows.findIndex((row) => row.matches("[aria-current='true'], [aria-selected='true']"));
  const next = rows[Math.min(rows.length - 1, Math.max(0, current + step))]!;
  if (next === rows[current]) return true;
  next.click();
  next.scrollIntoView({ block: "nearest" });
  return true;
}

if (typeof window !== "undefined")
  window.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey) return;
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.shiftKey && event.code === "KeyL") {
      event.preventDefault();
      setThemePreference(resolveTheme() === "dark" ? "light" : "dark");
      return;
    }
    if (mod && !event.shiftKey && event.code === "KeyS") {
      // 저장할 곳이 없어도 브라우저의 "페이지 저장" 창은 띄우지 않는다.
      event.preventDefault();
      if (typing(document.activeElement) || topDialog()) clickSave();
      else window.dispatchEvent(new Event(TOGGLE_SIDEBAR));
      return;
    }
    if (mod || event.shiftKey || typing(document.activeElement)) return;
    if (event.code === "Slash" && focusSearch()) event.preventDefault();
    else if ((event.code === "KeyJ" || event.code === "KeyK") && !topDialog() && moveRow(event.code === "KeyJ" ? 1 : -1)) event.preventDefault();
  });
