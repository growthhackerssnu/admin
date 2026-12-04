import type { ReactNode } from "react";
import { cn } from "cn";
import { useTabIndicator } from "@/lib/useTabIndicator";

// 보기 전환(role="tab" 버튼 묶음)을 세그먼트 컨트롤 모양으로 — 고른 칸의 흰 알약이 미끄러져 옮겨 간다(ToggleGroup과 같은 움직임).
export function SegmentedTabs({ indicator, label, className, children }: { indicator: string; label?: string; className?: string; children: ReactNode }) {
  const ref = useTabIndicator(indicator, { pill: true });
  return (
    <div ref={ref} role="tablist" aria-label={label} className={cn(className)}>
      {children}
    </div>
  );
}
