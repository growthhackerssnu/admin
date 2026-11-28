import type { ReactNode } from "react";

/**
 * 앱 화면 맨 위 제목 줄. 모든 화면이 같은 간격·글자 크기를 쓰도록 여기 한 곳에서 그린다
 * (스타일은 design-system/layout.css의 .page-header). 계정·로그아웃은 사이드바 아래에 있으므로
 * actions에는 그 화면의 일(저장·새 창 열기 등)만 넣는다.
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        {eyebrow && <div className="page-header__eyebrow">{eyebrow}</div>}
        <h1 className="page-header__title">{title}</h1>
        {subtitle && <div className="page-header__subtitle">{subtitle}</div>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  );
}
