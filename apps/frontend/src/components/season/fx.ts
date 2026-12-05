import type { MouseEvent } from "react";

// 테마 장식의 움직임 도우미(SeasonDecor·ChristmasDecor). 모양은 season-decor.css.
/** 누른 자리에서 터져 나오는 조각(꽃잎·낙엽·물방울·색종이). */
export function burst(event: MouseEvent, shapes: string[], count = 18) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    s.className = "ssn-burst";
    s.style.left = `${event.clientX}px`;
    s.style.top = `${event.clientY}px`;
    s.style.backgroundImage = shapes[i % shapes.length]!;
    s.style.setProperty("--dx", `${(Math.random() - 0.5) * 220}px`);
    s.style.setProperty("--dy", `${-40 - Math.random() * 140}px`);
    s.style.setProperty("--rot", `${Math.random() * 720 - 360}deg`);
    s.addEventListener("animationend", () => s.remove());
    document.body.appendChild(s);
  }
}

/** 클래스를 붙였다가 애니메이션이 끝나면 뗀다(다시 누르면 다시 움직인다). */
export function play(el: Element, className: string) {
  el.classList.remove(className);
  void (el as HTMLElement).getBoundingClientRect();
  el.classList.add(className);
  el.addEventListener("animationend", () => el.classList.remove(className), { once: true });
}

