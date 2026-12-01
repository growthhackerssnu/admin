import { RoundAvatar } from "@/components/ui/person-avatar";
import { useCallback, useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ListFilter } from "@/components/ui/list-filter";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import type { Actor } from "./contracts";
import {
  pipelineStageLabel,
  pipelineStages,
  type HistoryRepository,
  type PipelineBoard as Board,
  type PipelineCard,
  type PipelineFocus,
  type PipelineQuery,
  type PipelineStage,
} from "./historyContracts";

const focusCards: { value: PipelineFocus; label: string; hint: string }[] = [
  { value: "projects", label: "프로젝트한 기업", hint: "협업 이력이 있는 기업" },
  { value: "active", label: "이번 분기 연락 중", hint: "이번 분기에 연락해 답을 기다리거나 논의 중" },
  { value: "recontact", label: "재수주 후보", hint: "프로젝트가 2–4분기 전에 끝났고 이번 분기 연락이 없는 기업" },
];
const dateLabel = (date: string | null) =>
  date ? new Date(date).toLocaleDateString("ko-KR", { year: "2-digit", month: "numeric", day: "numeric" }) : "연락 기록 없음";

/** 보드가 바꾸는 조회 조건. 검색어는 위쪽 검색창과 함께 쓴다. */
export type BoardFilters = Pick<PipelineQuery, "owner" | "industry" | "focus">;

export function PipelineBoard({
  repository,
  search,
  filters,
  onFiltersChange,
  owners,
  selectedId,
  refreshKey,
  onOpen,
}: {
  repository: HistoryRepository;
  search: string;
  filters: BoardFilters;
  onFiltersChange: (filters: BoardFilters) => void;
  owners: Actor[];
  selectedId: string | null;
  refreshKey: number;
  onOpen: (card: PipelineCard) => void;
}) {
  const [board, setBoard] = useState<Board>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dropTarget, setDropTarget] = useState<PipelineStage | null>(null);
  const [moreFilters, setMoreFilters] = useState(filters.owner !== "all");
  const request = useRef(0);
  const live = repository.mode === "live";
  const query: PipelineQuery = { query: search, ...filters };
  const queryKey = JSON.stringify(query);

  const load = useCallback(async () => {
    if (!repository.loadPipeline) return;
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const next = await repository.loadPipeline(JSON.parse(queryKey));
      if (id === request.current) setBoard(next);
    } catch (e) {
      if (id === request.current)
        setError(e instanceof Error ? e.message : "보드를 불러오지 못했습니다.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [repository, queryKey]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), live && search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, live, search, refreshKey]);

  const loadMore = async (stage: PipelineStage, offset: number) => {
    try {
      const next = await repository.loadPipeline!({ ...query, stage, offset });
      const column = next.stages[0];
      setBoard((b) =>
        b && {
          ...b,
          stages: b.stages.map((c) =>
            c.stage === stage ? { ...column, cards: [...c.cards, ...column.cards] } : c,
          ),
        },
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "더 불러오지 못했습니다.");
    }
  };

  // 화면을 먼저 바꾸고 저장한다. 실패하면 옮기기 전 보드로 되돌린다.
  // 기록으로 계산한 단계로 옮기면 직접 정한 단계를 지운다(자동 단계로 복귀).
  const move = async (card: PipelineCard, stage: PipelineStage | null) => {
    const target = stage ?? card.autoStage;
    if (!board || !repository.movePipelineStage) return;
    if (target === card.stage && (stage !== null || !card.override)) return;
    const before = board;
    const keep = target !== card.autoStage;
    const moved: PipelineCard = {
      ...card,
      stage: target,
      override: keep ? { setAt: new Date().toISOString(), setBy: null } : null,
    };
    setBoard({
      ...board,
      stages: board.stages.map((c) =>
        c.stage === card.stage && c.stage === target
          ? { ...c, cards: c.cards.map((x) => (x.id === card.id ? moved : x)) }
          : c.stage === card.stage
            ? { ...c, count: c.count - 1, cards: c.cards.filter((x) => x.id !== card.id) }
            : c.stage === target
              ? { ...c, count: c.count + 1, cards: [moved, ...c.cards] }
              : c,
      ),
    });
    try {
      await repository.movePipelineStage(card.id, keep ? target : null);
      toast.success(`${card.name}을(를) ${pipelineStageLabel(target)}(으)로 옮겼습니다.`);
      void load();
    } catch (e) {
      setBoard(before);
      toast.error(e instanceof Error ? e.message : "단계를 옮기지 못했습니다.");
    }
  };
  const findCard = (id: string) =>
    board?.stages.flatMap((c) => c.cards).find((c) => c.id === id);

  return (
    <div className="pb-root">
      <section className="pb-summary" aria-label="기업 요약">
        {focusCards.map((f) => {
          const active = filters.focus === f.value;
          return (
            <button
              key={f.value}
              type="button"
              className="pb-summary-card"
              aria-pressed={active}
              title={f.hint}
              onClick={() => onFiltersChange({ ...filters, focus: active ? null : f.value })}
            >
              <span className="pb-summary-value">{board ? board.summary[f.value] : "—"}</span>
              <span className="pb-summary-label">{f.label}</span>
            </button>
          );
        })}
        <div className="pb-filters">
          {Boolean(board?.industries.length) && (
            <ListFilter
              label="산업 필터"
              value={filters.industry}
              options={[
                { value: "all", label: "전체 산업" },
                ...board!.industries.map((i) => ({ value: i, label: i })),
              ]}
              onChange={(industry) => onFiltersChange({ ...filters, industry })}
            />
          )}
          {moreFilters && (
            <ListFilter
              label="담당자 필터"
              value={filters.owner}
              options={[
                { value: "all", label: "전체 담당" },
                ...owners.map((o) => ({ value: o.id, label: o.name, icon: <RoundAvatar src={o.photo} name={o.name} size={16} /> })),
              ]}
              onChange={(owner) => onFiltersChange({ ...filters, owner })}
            />
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={moreFilters}
            onClick={() => {
              if (moreFilters && filters.owner !== "all")
                onFiltersChange({ ...filters, owner: "all" });
              setMoreFilters(!moreFilters);
            }}
          >
            {moreFilters ? "필터 접기" : "필터 더보기"}
          </Button>
        </div>
      </section>
      {error && <WorkspaceError message={error} onRetry={() => void load()} />}
      <div className="pb-board" aria-busy={loading}>
        {pipelineStages.map(({ value, label }) => {
          const column = board?.stages.find((c) => c.stage === value);
          return (
            <section
              key={value}
              className="pb-column"
              aria-label={`${label} ${column?.count ?? 0}곳`}
              data-drop={dropTarget === value || undefined}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes("text/plain")) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDropTarget(value);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  setDropTarget(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDropTarget(null);
                const card = findCard(e.dataTransfer.getData("text/plain"));
                if (card) void move(card, value === card.autoStage ? null : value);
              }}
            >
              <header className="pb-column-head">
                <h2>{label}</h2>
                <span className="pb-count">{column?.count ?? 0}</span>
              </header>
              <div className="pb-cards">
                {!board && loading && <Skeleton className="h-24 w-full" />}
                {column?.cards.map((card) => (
                  <Card
                    key={card.id}
                    card={card}
                    selected={card.id === selectedId}
                    onOpen={() => onOpen(card)}
                    onMove={(stage) => void move(card, stage)}
                  />
                ))}
                {column && !column.cards.length && (
                  <p className="pb-empty">
                    {value === "candidate"
                      ? "검색하거나 카드를 끌어 놓으면 여기에 올라옵니다."
                      : "기업 없음"}
                  </p>
                )}
                {column?.hasMore && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void loadMore(value, column.cards.length)}
                  >
                    더 보기 ({column.count - column.cards.length})
                  </Button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({
  card,
  selected,
  onOpen,
  onMove,
}: {
  card: PipelineCard;
  selected: boolean;
  onOpen: () => void;
  onMove: (stage: PipelineStage | null) => void;
}) {
  return (
    <article
      className="pb-card"
      data-selected={selected || undefined}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", card.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      // 카드 아무 데나 눌러도 연다. 단계 이동 메뉴·링크 같은 안쪽 버튼을 누른 건 그 버튼이 처리한다.
      // 키보드 사용자는 제목 버튼으로 연다(카드 자체는 포커스를 받지 않는다).
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, [role='menu'], [role='menuitem']")) return;
        onOpen();
      }}
    >
      <div className="pb-card-head">
        <button type="button" className="pb-card-open" onClick={onOpen}>
          <strong>{card.name}</strong>
        </button>
        {/* 끌어 놓기를 못 쓰는 키보드·화면 낭독기 사용자를 위한 같은 동작. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${card.name} 단계 이동`}>
              <MoreHorizontal size={15} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>단계 이동</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={card.stage}
              onValueChange={(v) => {
                const stage = v as PipelineStage;
                onMove(stage === card.autoStage ? null : stage);
              }}
            >
              {pipelineStages.map((s) => (
                <DropdownMenuRadioItem key={s.value} value={s.value}>
                  {s.label}
                  {s.value === card.autoStage ? " (기록 기준)" : ""}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {card.override && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => onMove(null)}>
                  기록 기준 단계로 되돌리기
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {card.description && <p className="pb-card-desc">{card.description}</p>}
      <div className="pb-card-badges">
        {card.recontact && <WorkspaceStatus tone="warning">재수주 후보</WorkspaceStatus>}
        {card.projectCount > 0 && <WorkspaceStatus>프로젝트 {card.projectCount}건</WorkspaceStatus>}
        {card.override && (
          <WorkspaceStatus
            tone="info"
            title={`${card.override.setBy?.name ?? "직접"} · ${new Date(card.override.setAt).toLocaleDateString("ko-KR")}에 옮김. 새 연락·결과 기록이 생기면 기록 기준 단계로 돌아갑니다.`}
          >
            직접 옮김
          </WorkspaceStatus>
        )}
      </div>
      <footer className="pb-card-meta">
        {card.owner ? (
          <span className="pb-owner">
            <RoundAvatar src={card.owner.photo} size={20} name={card.owner.name} />
            {card.owner.name}
          </span>
        ) : (
          <span className="pb-owner">담당 미기록</span>
        )}
        <span>{dateLabel(card.lastTouchAt)}</span>
      </footer>
    </article>
  );
}
