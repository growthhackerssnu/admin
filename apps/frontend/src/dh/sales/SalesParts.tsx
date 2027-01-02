import { FacetButton } from "@/components/ui/facet-filter";
import { TabBar, TabBarItem } from "@/components/ui/tab-bar";
import { useDhParams } from "@/dh/dhRoutes";
import { LiveNumber } from "@/components/ui/live-number";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ListFilter } from "@/components/ui/list-filter";
import { RoundAvatar } from "@/components/ui/person-avatar";
import type { Actor } from "../listup/review/contracts";
import { lensHref, sharedFiltersOf, type SalesLens } from "./salesRoutes";
import { toast } from "sonner";
import { priorities, priorityLabels, type Priority } from "../listup/review/crm";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ownersLabel, ownersOf, salesPath, type SalesBoard, type SalesSettings } from "./salesApi";
import { Input } from "@/components/ui/input";
import "./sales.css";

/**
 * 수주 관리 안의 탭: 이번 주 · 파이프라인. 예전 "기업" 탭(기업 관리)은 파이프라인의 "기업 목록" 보기로 합쳤다
 * (같은 기업들을 시즌 컨택 보드로 보느냐, 기업 하나당 한 줄로 보느냐의 차이라서).
 */
export function SalesTabs({ current, season, count }: { current: "home" | "pipeline" | "recontact"; season?: string; /** 오늘 할 일 개수 */ count?: number }) {
  // 탭: 이번 주(목표·미팅) · 파이프라인(시즌 전체 상황) · 재컨택할 곳(새로 연락할 지난 기업).
  const tabs = [
    { key: "home", label: "이번 주", to: salesPath.home(season) },
    { key: "pipeline", label: "파이프라인", to: salesPath.pipeline(season) },
    { key: "recontact", label: "재컨택할 곳", to: salesPath.recontact(season) },
  ] as const;
  return (
    <TabBar indicator="sales" label="수주 관리">
      {tabs.map((t) => (
        <TabBarItem key={t.key} to={t.to} active={t.key === current} count={t.key === "home" ? count : undefined}>
          {t.label}
        </TabBarItem>
      ))}
    </TabBar>
  );
}

/**
 * 시즌 고르기: 이전·다음 화살표 + 드롭다운. 시즌은 계속 늘어나므로(서버가 컨택·프로젝트가 있는 모든 시즌과
 * 지금·다음 시즌을 최신순으로 준다) 고정 탭 대신 목록으로 둔다.
 */
export function SeasonPicker({ seasons, value, onChange }: { seasons: string[]; value: string; onChange: (season: string) => void }) {
  return (
    <div className="sales-season-picker" role="group" aria-label="수주 시즌">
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
    </div>
  );
}

/** 시즌 목표 바꾸기(정규·방학 시즌 목표, 팔로업 간격). 저장은 대외협력 팀장만(서버가 막는다). */
function GoalEditor({ settings, onSave, onClose }: { settings: SalesSettings; onSave: (next: SalesSettings) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(settings);
  const [saving, setSaving] = useState(false);
  const num = (key: "regularTarget" | "vacationTarget" | "followUpDays", raw: string) =>
    setValue({ ...value, [key]: Math.max(0, Math.round(Number(raw) || 0)) });
  return (
    <form
      className="sales-goal-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await onSave(value);
          onClose();
        } catch {
          // 알림은 onSave가 띄운다. 칸은 열어 둔다.
        } finally {
          setSaving(false);
        }
      }}
    >
      <label>
        정규 시즌(2·4Q) 목표
        <Input type="number" min={0} value={value.regularTarget} onChange={(e) => num("regularTarget", e.target.value)} />
      </label>
      <label>
        방학 시즌(1·3Q) 목표
        <Input type="number" min={0} value={value.vacationTarget} onChange={(e) => num("vacationTarget", e.target.value)} />
      </label>
      <label>
        팔로업 간격(일)
        <Input type="number" min={1} value={value.followUpDays} onChange={(e) => num("followUpDays", e.target.value)} />
      </label>
      <div className="sales-goal-editor__actions">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>취소</Button>
        <Button type="submit" size="sm" disabled={saving}>저장</Button>
      </div>
    </form>
  );
}

/** 시즌 목표(확정 n / 목표, 킥오프까지 N주, 진한 칸 확정 · 옅은 칸 미팅까지 간 곳)와 퍼널. onSaveSettings가 있으면 목표를 바꿀 수 있다. */
export function GoalCard({ board, onSaveSettings, compact }: { board: SalesBoard; onSaveSettings?: (next: SalesSettings) => Promise<void>; /** 단계별 숫자 없이 목표 줄만(오늘 할 일) */ compact?: boolean }) {
  const { goal } = board;
  const [editing, setEditing] = useState(false);
  const pct = (n: number) => (goal.target ? Math.min(100, Math.round((n / goal.target) * 100)) : 0);
  const wonPct = pct(goal.won);
  const likelyPct = Math.min(100 - wonPct, pct(goal.likely));
  return (
    <section className="sales-card sales-goal" aria-label="시즌 목표">
      <div className="sales-goal-meter">
        <div className="sales-goal-line">
          <span className="sales-muted">{board.season} 수주 목표</span>
          {onSaveSettings ? (
            <button type="button" className="sales-goal-number sales-goal-open" aria-expanded={editing} aria-label={`확정 ${goal.won}건, 목표 ${goal.target}건. 눌러서 목표 바꾸기`} title="눌러서 목표 바꾸기" onClick={() => setEditing(!editing)}>
              <LiveNumber value={goal.won} /> / {goal.target}건
            </button>
          ) : (
            <strong className="sales-goal-number"><LiveNumber value={goal.won} /> / {goal.target}건</strong>
          )}
          <span className="sales-muted">{goal.ended ? `킥오프 ${goal.kickoff.slice(5).replace("-", "/")} 지남` : `킥오프까지 ${goal.weeksLeft}주`}</span>
        </div>
        {editing && onSaveSettings && <GoalEditor settings={board.settings} onSave={onSaveSettings} onClose={() => setEditing(false)} />}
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
        {!compact && <span className="sales-caption">진한 칸 확정 · 옅은 칸 미팅까지 간 곳(예상)</span>}
      </div>
      {!compact && <dl className="sales-funnel">
        {board.funnel.map((f) => (
          <div key={f.column}>
            <dt>{f.label}</dt>
            <dd>{f.count}</dd>
            <span className="sales-caption" data-warn={f.warn || undefined}>{f.hint}</span>
          </div>
        ))}
      </dl>}
    </section>
  );
}

/**
 * 파이프라인 보기 전환: 이번 시즌(이 시즌 컨택 보드) / 전체 기업(기업당 한 줄, 시즌과 상관없이).
 * 검색어·담당자·우선순위 필터는 주소에 있어 바꿔도 그대로다.
 */
export function SalesLensSwitch({ current }: { current: SalesLens }) {
  const [params] = useDhParams();
  const lenses = [
    { key: "board", label: "이번 시즌", hint: "이번 시즌 컨택을 단계별 보드로" },
    { key: "companies", label: "전체 기업", hint: "연락·컨택·프로젝트가 있는 모든 기업을 한 줄씩" },
  ] as const;
  return (
    <nav className="sales-lens" aria-label="파이프라인 보기">
      {lenses.map((l) => (
        <Link key={l.key} to={lensHref(params, l.key)} title={l.hint} aria-current={l.key === current ? "page" : undefined}>{l.label}</Link>
      ))}
    </nav>
  );
}

/**
 * 두 보기 공통 도구 줄 앞부분: 보기 전환 · 검색 · 담당자 · 우선순위 1–2. 자리를 같게 둬서 보기를 바꿔도 손이 같은 곳으로 간다.
 * 값은 주소(q·owner·prio)에 쓰고 읽는다. children은 그 보기에만 있는 필터.
 */
export function SalesToolbar({ lens, owners, filters, onFilters, children }: {
  lens: SalesLens;
  owners: Actor[];
  /** 이 보기에만 있는 켜고 끄는 필터. 우선순위와 함께 '필터' 버튼 하나로 묶는다. */
  filters?: { value: string; label: string; on: boolean }[];
  onFilters?: (on: string[]) => void;
  children?: ReactNode;
}) {
  const [params, setParams] = useDhParams();
  const f = sharedFiltersOf(params);
  // 검색어는 입력 중에 주소를 매번 바꾸지 않도록 화면 값으로 먼저 받고 잠깐 뒤에 쓴다.
  const [query, setQuery] = useState(f.query);
  useEffect(() => setQuery(f.query), [f.query]);
  const write = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  useEffect(() => {
    if (query === f.query) return;
    const t = setTimeout(() => write("q", query.trim() || null), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);
  return (
    <div className="sales-toolbar" role="group" aria-label="파이프라인 검색·필터">
      <SalesLensSwitch current={lens} />
      <InputGroup className="sales-search">
        <InputGroupAddon><Search size={16} /></InputGroupAddon>
        <InputGroupInput aria-label="기업명 검색" placeholder="검색" value={query} onChange={(e) => setQuery(e.target.value)} />
      </InputGroup>
      <ListFilter
        label="담당자 필터"
        value={owners.some((o) => o.id === f.owner) ? f.owner : "all"}
        options={[
          { value: "all", label: "전체 담당" },
          ...owners.map((m) => ({ value: m.id, label: m.name, icon: <RoundAvatar src={m.photo} name={m.name} size={16} /> })),
        ]}
        onChange={(v) => write("owner", v === "all" ? null : v)}
      />
      <FacetButton
        label="필터"
        options={[{ value: "top", label: "우선순위 1–2" }, ...(filters ?? [])]}
        selected={[...(f.top ? ["top"] : []), ...(filters ?? []).filter((x) => x.on).map((x) => x.value)]}
        onChange={(next) => {
          if (next.includes("top") !== f.top) write("prio", next.includes("top") ? "top" : null);
          onFilters?.(next.filter((value) => value !== "top"));
        }}
      />
      {children && <div className="sales-toolbar-own">{children}</div>}
    </div>
  );
}

/**
 * 우선순위(노션 수주 현황의 "우선순위"). 고르면 바로 저장하고, 서버가 노션에도 반영한다(PATCH /engagements/{id}).
 * compact: 카드·줄 안에서 "우선 2"처럼 짧게 보인다. 펼치면 노션 선택지 이름 전체가 보인다.
 */
/** 담당자: 모두의 사진 + "이름 외 N명". */
export function OwnersName({ deal, photoOf, size = 20 }: { deal: { owner: Actor; owners?: Actor[] }; photoOf: (id: string) => string | null | undefined; size?: number }) {
  return (
    <span className="sales-owners" title={ownersOf(deal).map((o) => o.name).join(", ")}>
      <span className="sales-owners-photos">
        {ownersOf(deal).slice(0, 3).map((o) => <RoundAvatar key={o.id} src={photoOf(o.id)} name={o.name} size={size} />)}
      </span>
      <span className="sales-ellipsis">{ownersLabel(deal)}</span>
    </span>
  );
}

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
          toast.error(e instanceof Error ? e.message : "우선순위를 바꾸지 못했어요.");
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
      <SelectContent position="popper" align="start" className="dw-select-content sales-priority-menu">
        <SelectItem value="none"><span className="sales-priority-pill" data-level="none">미정</span></SelectItem>
        {priorities.map((p) => (
          <SelectItem key={p} value={p}><span className="sales-priority-pill" data-level={p}>{priorityLabels[p]}</span></SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
