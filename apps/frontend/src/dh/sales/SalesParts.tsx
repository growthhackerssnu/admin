import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { priorities, priorityLabels, type Priority } from "../listup/review/crm";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { salesPath, type SalesBoard } from "./salesApi";
import "./sales.css";

/**
 * 수주 관리 안의 탭: 오늘 할 일 · 파이프라인. 예전 "기업" 탭(기업 관리)은 파이프라인의 "기업 목록" 보기로 합쳤다
 * (같은 기업들을 시즌 컨택 보드로 보느냐, 기업 하나당 한 줄로 보느냐의 차이라서).
 */
export function SalesTabs({ current, season, count }: { current: "home" | "pipeline"; season?: string; /** 오늘 할 일 개수 */ count?: number }) {
  const tabs = [
    { key: "home", label: "오늘 할 일", to: salesPath.home(season) },
    { key: "pipeline", label: "파이프라인", to: salesPath.pipeline(season) },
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

/** 파이프라인 보기: 이번 시즌 컨택 보드 / 기업 목록(기업당 한 줄, 시즌과 상관없이 전체). */
export function SalesLensSwitch({ current, season }: { current: "board" | "companies"; season?: string }) {
  const lenses = [
    { key: "board", label: "시즌 보드", to: salesPath.pipeline(season) },
    { key: "companies", label: "기업 목록", to: salesPath.companies() },
  ] as const;
  return (
    <nav className="sales-lens" aria-label="파이프라인 보기">
      {lenses.map((l) => (
        <Link key={l.key} to={l.to} aria-current={l.key === current ? "page" : undefined}>{l.label}</Link>
      ))}
    </nav>
  );
}

/**
 * 우선순위(노션 수주 현황의 "우선순위"). 고르면 바로 저장하고, 서버가 노션에도 반영한다(PATCH /engagements/{id}).
 * compact: 카드·줄 안에서 "우선 2"처럼 짧게 보인다. 펼치면 노션 선택지 이름 전체가 보인다.
 */
export function PrioritySelect({
  value,
  onSave,
  compact = false,
  disabled,
  label,
}: {
  value: string | null;
  onSave: (priority: Priority | null) => Promise<unknown>;
  compact?: boolean;
  disabled?: boolean;
  /** 화면 낭독기용 이름(예: "토스뱅크 우선순위"). */
  label: string;
}) {
  const [shown, setShown] = useState(value);
  const [pending, setPending] = useState(false);
  useEffect(() => setShown(value), [value]);
  const known = shown && shown in priorityLabels ? (shown as Priority) : null;
  return (
    <Select
      value={known ?? "none"}
      disabled={disabled || pending}
      onValueChange={async (v) => {
        const next = v === "none" ? null : (v as Priority);
        const before = shown;
        setShown(next);
        setPending(true);
        try {
          await onSave(next);
          toast.success(`우선순위를 ${next ? priorityLabels[next] : "미정"}(으)로 바꿨어요. 노션에도 반영돼요.`);
        } catch (e) {
          setShown(before);
          toast.error(e instanceof Error ? e.message : "우선순위를 바꾸지 못했습니다.");
        } finally {
          setPending(false);
        }
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={label}
        title={known ? `우선순위 ${priorityLabels[known]} · 눌러서 바꾸기` : "우선순위 미정 · 눌러서 정하기"}
        className="sales-priority"
        data-compact={compact || undefined}
        data-level={known ?? "none"}
      >
        <SelectValue>{compact ? `우선 ${known ?? "–"}` : known ? priorityLabels[known] : "우선순위 미정"}</SelectValue>
      </SelectTrigger>
      <SelectContent className="dw-select-content">
        <SelectItem value="none">미정</SelectItem>
        {priorities.map((p) => (
          <SelectItem key={p} value={p}>{priorityLabels[p]}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
