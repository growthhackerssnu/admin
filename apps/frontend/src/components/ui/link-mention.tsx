import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import "./link-mention.css";

/**
 * 노션의 링크 멘션처럼: 작은 로고(없으면 이름 첫 글자) + 이름을 한 덩어리 링크로 그린다.
 * 글 사이에 섞여도 "눌러서 가는 곳"으로 보이게 하려는 것 — 프로젝트(기업 로고)·기업 링크가 쓴다.
 */
export function LinkMention({ to, icon, children }: { to: string; icon?: string | null; children: ReactNode }) {
  const initial = typeof children === "string" ? children.trim().slice(0, 1) : "";
  return (
    <Link to={to} className="link-mention">
      {icon ? (
        <img className="link-mention__icon" src={icon} alt="" loading="lazy" />
      ) : (
        <span className="link-mention__icon link-mention__icon--initial" aria-hidden>
          {initial}
        </span>
      )}
      <span className="link-mention__text">{children}</span>
    </Link>
  );
}
