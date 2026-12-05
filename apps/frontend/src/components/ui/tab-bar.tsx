import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "cn";
import { useTabIndicator } from "@/lib/useTabIndicator";

// 화면 위 탭 줄 하나. 페이지를 옮기는 탭(to)과 한 화면 안에서 내용을 바꾸는 탭(onClick)을 같은 모양으로 그린다.
// 모양은 공용 Tabs(TabsList·TabsTrigger)와 같고(design-system/layout.css .ds-tab-bar), 고른 탭 밑줄은 미끄러져 옮겨 간다.
export function TabBar({ indicator, label, className, children }: { indicator: string; label: string; className?: string; children: ReactNode }) {
  const ref = useTabIndicator(indicator);
  return (
    <nav ref={ref} aria-label={label} className={cn("ds-tab-bar", className)}>
      {children}
    </nav>
  );
}

export function TabBarItem({ active, to, onClick, count, children }: { active: boolean; to?: string; onClick?: () => void; count?: number; children: ReactNode }) {
  const content = (
    <>
      {children}
      {count ? <span className="ds-count-badge">{count}</span> : null}
    </>
  );
  const current = active ? "page" : undefined;
  return to ? (
    <Link to={to} className="ds-tab-bar__item" aria-current={current}>
      {content}
    </Link>
  ) : (
    <button type="button" className="ds-tab-bar__item" aria-current={current} onClick={onClick}>
      {content}
    </button>
  );
}
