import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { salesPath, type SalesBoard } from "./salesApi";
import "./sales.css";

/** 수주 관리 안의 탭. 기업 관리(기업·컨택 이력·기업 상세)를 "기업" 탭으로 합쳤다. */
export function SalesTabs({ current, season, count }: { current: "home" | "pipeline" | "companies"; season?: string; /** 오늘 할 일 개수 */ count?: number }) {
  const tabs = [
    { key: "home", label: "오늘 할 일", to: salesPath.home(season) },
    { key: "pipeline", label: "파이프라인", to: salesPath.pipeline(season) },
    { key: "companies", label: "기업", to: salesPath.companies() },
  ] as const;
  return (
    <nav className="sales-tabs" aria-label="수주 관리">
      {tabs.map((t) => (
        <Link key={t.key} to={t.to} className="sales-tab" aria-current={t.key === current ? "page" : undefined}>
          {t.label}
          {t.key === "home" && count ? <span className="sales-tab-badge">{count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/**
 * 시즌 고르기: 이전·다음 화살표 + 드롭다운. 시즌은 계속 늘어나므로(서버가 컨택·프로젝트가 있는 모든 시즌과
 * 지금·다음 시즌을 최신순으로 준다) 고정 탭 대신 목록으로 둔다.
 */
export function SeasonPicker({ seasons, value, onChange }: { seasons: string[]; value: string; onChange: (season: string) => void }) {
  const i = seasons.indexOf(value);
  const older = i >= 0 ? seasons[i + 1] : undefined;
  const newer = i > 0 ? seasons[i - 1] : undefined;
  return (
    <div className="sales-season-picker" role="group" aria-label="수주 시즌">
      <Button variant="outline" size="icon-sm" aria-label="이전 시즌" disabled={!older} onClick={() => older && onChange(older)}>
        <ChevronLeft size={15} />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" className="sales-season-trigger" aria-label="시즌 선택">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="dw-select-content">
          {seasons.map((s) => (
            <SelectItem key={s} value={s}>{s}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" size="icon-sm" aria-label="다음 시즌" disabled={!newer} onClick={() => newer && onChange(newer)}>
        <ChevronRight size={15} />
      </Button>
    </div>
  );
}

/** 시즌 목표(확정 n / 목표, 킥오프까지 N주, 진한 칸 확정 · 옅은 칸 미팅까지 간 곳)와 퍼널. */
export function GoalCard({ board }: { board: SalesBoard }) {
  const { goal } = board;
  const pct = (n: number) => (goal.target ? Math.min(100, Math.round((n / goal.target) * 100)) : 0);
  const wonPct = pct(goal.won);
  const likelyPct = Math.min(100 - wonPct, pct(goal.likely));
  return (
    <section className="sales-card sales-goal" aria-label="시즌 목표">
      <div className="sales-goal-meter">
        <div className="sales-goal-line">
          <span className="sales-muted">{board.season} 수주 목표</span>
          <strong className="sales-goal-number">{goal.won} / {goal.target}건</strong>
          <span className="sales-muted">{goal.ended ? `킥오프 ${goal.kickoff.slice(5).replace("-", "/")} 지남` : `킥오프까지 ${goal.weeksLeft}주`}</span>
        </div>
        <div
          className="sales-bar"
          role="meter"
          aria-label={`확정 ${goal.won}건, 미팅까지 간 곳 ${goal.likely}곳, 목표 ${goal.target}건`}
          aria-valuemin={0}
          aria-valuemax={goal.target}
          aria-valuenow={goal.won}
        >
          <span className="sales-bar-won" style={{ width: `${wonPct}%` }} />
          <span className="sales-bar-likely" style={{ width: `${likelyPct}%` }} />
        </div>
        <span className="sales-caption">진한 칸 확정 · 옅은 칸 미팅까지 간 곳(예상)</span>
      </div>
      <dl className="sales-funnel">
        {board.funnel.map((f) => (
          <div key={f.column}>
            <dt>{f.label}</dt>
            <dd>{f.count}</dd>
            <span className="sales-caption" data-warn={f.warn || undefined}>{f.hint}</span>
          </div>
        ))}
      </dl>
    </section>
  );
}
