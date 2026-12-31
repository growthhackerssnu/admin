import { useEffect, useState } from "react";

// 데스크톱 보기: 페이지를 이 폭으로 그린 뒤 칸에 맞게 줄인다(좁은 칸에 그대로 띄우면 홈페이지가 휴대폰 모양이 된다).
export const DESKTOP_WIDTH = 1280;
export const MOBILE_WIDTH = 390;

// 미리보기 칸 크기에 맞춰 iframe을 줄이는 배율. 칸보다 좁은 페이지(모바일)는 줄이지 않는다.
// 칸은 목록을 받은 뒤에야 그려지므로 callback ref로 붙는 순간부터 잰다.
export function useFit(width: number) {
  const [el, stage] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  const scale = box.w ? Math.min(1, box.w / width) : 1;
  return { stage, scale, height: box.h ? box.h / scale : 0 };
}
