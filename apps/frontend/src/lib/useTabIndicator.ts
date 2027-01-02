import { useLayoutEffect, useState } from "react";

// 탭 밑줄이 고른 탭으로 미끄러져 간다(애플 세그먼트 컨트롤처럼). 탭 줄 하나에 밑줄 막대 하나를 두고
// 고른 탭([aria-current="page"] 또는 Radix [data-state="active"])의 위치·너비로 옮긴다.
// 탭을 누르면 화면이 통째로 바뀌어 탭 줄도 새로 그려지므로, 탭 줄 이름(key)마다 마지막 위치를 기억해 두고
// 새로 그려지면 그 자리에서 출발한다. 각 탭의 원래 밑줄은 .ds-tab-slide가 숨긴다(design-system/layout.css).
const last = new Map<string, { x: number; w: number }>();
const ACTIVE = '[aria-current="page"], [data-state="active"], [data-state="on"], [aria-pressed="true"], [aria-selected="true"]';

/**
 * 탭 줄 요소에 ref={돌려준 함수}로 붙인다. 탭 줄이 나중에 그려져도(조건부) 그때 붙는다.
 * pill: 밑줄 대신 고른 칸 전체를 덮는 알약(세그먼트 컨트롤, ToggleGroup type="single").
 */
export function useTabIndicator(key: string, { pill = false }: { pill?: boolean } = {}) {
  const [nav, setNav] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!nav) return;
    const slide = pill ? "ds-seg-slide" : "ds-tab-slide";
    nav.classList.add(slide);
    const bar = document.createElement("span");
    bar.className = pill ? "ds-seg-indicator" : "ds-tab-indicator";
    bar.setAttribute("aria-hidden", "true");
    nav.appendChild(bar);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const place = (animate: boolean) => {
      const active = [...nav.children].find((el): el is HTMLElement => el instanceof HTMLElement && el.matches(ACTIVE));
      if (!active) return void (bar.style.opacity = "0");
      const pos = { x: active.offsetLeft, w: active.offsetWidth };
      bar.style.transition = animate && !reduce ? "" : "none";
      bar.style.opacity = "1";
      bar.style.width = `${pos.w}px`;
      bar.style.transform = `translateX(${pos.x}px)`;
      if (pill) {
        bar.style.top = `${active.offsetTop}px`;
        bar.style.height = `${active.offsetHeight}px`;
      }
    };

    // 지난 자리에서 시작 → 다음 프레임에 새 자리로(미끄러짐).
    const from = last.get(key);
    if (from) {
      bar.style.transition = "none";
      bar.style.width = `${from.w}px`;
      bar.style.transform = `translateX(${from.x}px)`;
      void bar.offsetWidth;
    }
    const frame = requestAnimationFrame(() => place(Boolean(from)));

    // 같은 화면 안에서 탭이 바뀌면(속성 변경) 미끄러지고, 크기가 바뀌면(글꼴·창 크기) 바로 맞춘다.
    const mo = new MutationObserver(() => place(true));
    // 탭 이름 옆 숫자가 나중에 떠도 밑줄이 따라가게 탭 하나하나의 폭도 본다.
    mo.observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current", "data-state", "aria-pressed", "aria-selected"] });
    // ResizeObserver는 observe하자마자 한 번 부른다 — 그때 바로 맞추면 막 시작한 미끄러짐이 끊기므로 첫 번은 건너뛴다.
    let first = true;
    // 고른 칸 글자가 굵어지면 줄 폭이 바뀌어 여기가 불린다 — 바로 맞추면(애니메이션 끔) 막 시작한 미끄러짐이 끊기므로 미끄러지게 맞춘다.
    const ro = new ResizeObserver(() => {
      if (first) return void (first = false);
      place(true);
    });
    ro.observe(nav);
    for (const child of nav.children) if (child !== bar) ro.observe(child);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      ro.disconnect();
      // 지금 눈에 보이는 자리(미끄러지는 중이면 그 중간)를 기억해 둔다 — 탭을 누르자마자 줄이 새로 그려져도
      // 새 줄의 막대가 거기서 출발해 끝까지 미끄러진다(눌린 뒤의 자리를 기억하면 새 줄에서는 움직이지 않았다).
      const cs = getComputedStyle(bar);
      if (cs.opacity !== "0") last.set(key, { x: new DOMMatrix(cs.transform).m41, w: parseFloat(cs.width) || 0 });
      bar.remove();
      nav.classList.remove(slide);
    };
  }, [nav, key, pill]);
  return setNav;
}
