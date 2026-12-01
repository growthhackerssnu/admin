import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { RoundAvatar } from "@/components/ui/person-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuItem,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AssignDialog, MoveDialog, ProjectDialog } from "./SalesDialogs";
import { SeasonPicker, SalesTabs } from "./SalesParts";
import {
  averageDays,
  cardChip,
  columnGuides,
  columnLabels,
  dueLabel,
  lostReasonLabels,
  salesPath,
  shortSource,
  type Deal,
  type SalesColumn,
} from "./salesApi";
import { useSales } from "./useSales";

const OPEN_COLUMNS: SalesColumn[] = ["contacted", "meeting", "after", "won"];
const SHOW = 8;
type Filter = "active" | "mine" | "top" | "inbound" | "repeat";
const filterLabels: Record<Filter, string> = {
  active: "진행 중만",
  mine: "내 담당",
  top: "우선순위 1–2",
  inbound: "인바운드·소개",
  repeat: "재수주",
};

// ② 시즌 파이프라인 — 영업 단계별 보드. 카드를 끌어 옮기면 다음 할 일·날짜(무산은 사유·재연락 시점)를 묻는다.
export function SalesPipeline() {
  const role = useAppRole();
  const navigate = useNavigate();
  const { api, board, setBoard, error, reload, season, pickSeason, people } = useSales();
  const [assigning, setAssigning] = useState<Deal | null>(null);
  const [filters, setFilters] = useState<Set<Filter>>(new Set(["active"]));
  const [dropTarget, setDropTarget] = useState<SalesColumn | null>(null);
  const [moving, setMoving] = useState<{ deal: Deal; column: SalesColumn } | null>(null);
  const [project, setProject] = useState<Deal | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [lostOpen, setLostOpen] = useState(false);

  const toggle = (f: Filter) =>
    setFilters((old) => {
      const next = new Set(old);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });
  const visible = (board?.deals ?? []).filter(
    (d) =>
      (!filters.has("active") || d.stage !== "completed") &&
      (!filters.has("mine") || d.owner.id === board!.me.id) &&
      (!filters.has("top") || d.priority === "1" || d.priority === "2") &&
      (!filters.has("inbound") || d.source === "inbound" || d.source === "referral") &&
      (!filters.has("repeat") || d.repeat),
  );
  // 칸 안 순서: 기한 지남 → 다음 할 일 없음 → 나머지, 같은 묶음에선 오래 멈춘 곳부터.
  const rank = (d: Deal) => (d.nextActionDueDate && d.nextActionDueDate < board!.today ? 0 : !d.nextAction ? 1 : 2);
  const columnDeals = (c: SalesColumn) =>
    visible
      .filter((d) => d.column === c)
      .sort((a, b) => (c === "meeting" ? (a.nextMeetingAt ?? "").localeCompare(b.nextMeetingAt ?? "") : rank(a) - rank(b) || b.daysSinceTouch - a.daysSinceTouch));

  const startMove = (deal: Deal, column: SalesColumn) => {
    if (deal.column !== column) setMoving({ deal, column });
  };
  const signContract = async (deal: Deal) => {
    try {
      await api.patch(deal.id, { contractSignedAt: deal.contractSignedAt ? null : board!.today });
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했습니다.");
    }
  };

  const card = (deal: Deal) => {
    const chip = cardChip(deal, board!.today);
    return (
      <article
        key={deal.id}
        className="sales-deal"
        data-tone={deal.column === "won" ? "success" : chip?.tone === "danger" ? "danger" : chip?.tone === "warning" ? "warning" : deal.column === "meeting" ? "info" : undefined}
        draggable
        aria-label={deal.company.name}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", deal.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("button, a, [role='menu'], [role='menuitem']")) return;
          navigate(salesPath.deal(deal.company.id, deal.id));
        }}
      >
        <div className="sales-deal-head">
          <Link to={salesPath.deal(deal.company.id, deal.id)} className="sales-deal-name">{deal.company.name}</Link>
          {chip && <WorkspaceStatus tone={chip.tone}>{chip.text}</WorkspaceStatus>}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${deal.company.name} 단계 이동`}><MoreHorizontal size={15} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>단계 이동</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={deal.column} onValueChange={(v) => startMove(deal, v as SalesColumn)}>
                {[...OPEN_COLUMNS, "lost" as const].map((c) => (
                  <DropdownMenuRadioItem key={c} value={c}>{columnLabels[c]}</DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!people} onSelect={() => setAssigning(deal)}>담당자 바꾸기</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {deal.column === "won" ? (
          <>
            <div className="sales-deal-chips">
              <WorkspaceStatus asChild tone={deal.contractSignedAt ? "success" : "warning"}>
                <button type="button" className="sales-status-button" title={deal.contractSignedAt ? "눌러서 서명 취소" : "모두싸인 계약·NDA 서명을 마쳤으면 눌러요"} onClick={() => void signContract(deal)}>
                  {deal.contractSignedAt ? "계약 서명 완료" : "계약 서명 전"}
                </button>
              </WorkspaceStatus>
              <WorkspaceStatus tone={deal.projectCreated ? "success" : "warning"}>{deal.projectCreated ? "프로젝트 만듦" : "프로젝트 아직 안 만듦"}</WorkspaceStatus>
            </div>
            {!deal.projectCreated && <Button size="sm" onClick={() => setProject(deal)}>프로젝트 만들기</Button>}
          </>
        ) : deal.column === "lost" ? (
          <span className="sales-deal-line">{deal.lostReason ? lostReasonLabels[deal.lostReason] : "사유 미기록"}{deal.recontactOn ? ` · 재연락 ${deal.recontactOn}` : ""}</span>
        ) : deal.column === "meeting" && !deal.researcher ? (
          <span className="sales-deal-line" data-tone="danger">사전조사 담당자 없음</span>
        ) : (
          <span className="sales-deal-line">{deal.nextAction ? `${deal.nextAction}${deal.nextActionDueDate ? ` · ${dueLabel(deal.nextActionDueDate, board!.today)}` : ""}` : "—"}</span>
        )}
        <span className="sales-deal-meta">
          <RoundAvatar src={people?.members.find((m) => m.id === deal.owner.id)?.photo} name={deal.owner.name} size={16} />
          {shortSource[deal.source]} · 우선 {deal.priority ?? "-"} · {deal.owner.name}
          {deal.column === "after" && deal.lastMeetingAt ? ` · 미팅 ${deal.daysInStage}일 지남` : deal.column !== "won" && deal.column !== "meeting" ? ` · ${deal.daysInStage}일째` : ""}
        </span>
      </article>
    );
  };

  const dropProps = (column: SalesColumn) => ({
    "data-drop": dropTarget === column || undefined,
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes("text/plain")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      setDropTarget(column);
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDropTarget(null);
      const deal = board?.deals.find((d) => d.id === e.dataTransfer.getData("text/plain"));
      if (deal) startMove(deal, column);
    },
  });

  const lost = columnDeals("lost");
  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page sales-pipeline-page">
        <PageHeader
          eyebrow="대외협력"
          title="수주 관리"
          actions={board && <SeasonPicker seasons={board.seasons} value={board.season} onChange={pickSeason} />}
        />
        <SalesTabs current="pipeline" season={season} />
        <div className="sales-filters" role="group" aria-label="빠른 필터">
          {(Object.keys(filterLabels) as Filter[]).map((f) => (
            <button key={f} type="button" className="sales-filter" aria-pressed={filters.has(f)} onClick={() => toggle(f)}>{filterLabels[f]}</button>
          ))}
        </div>
        <p className="sales-muted">프로젝트가 끝난 기업과 지난 시즌 건은 숨겼어요. 카드를 끌어 단계를 옮기면 다음 할 일 날짜를 바로 물어봐요.</p>
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!board && !error && <Skeleton className="h-80 w-full" />}
        {board && (
          <div className="sales-board">
            {OPEN_COLUMNS.map((column) => {
              const deals = columnDeals(column);
              const avg = column === "won" ? null : averageDays(deals);
              const shown = expanded[column] ? deals : deals.slice(0, SHOW);
              return (
                <section key={column} className="sales-column" aria-label={`${columnLabels[column]} ${deals.length}곳`} {...dropProps(column)}>
                  <header className="sales-column-head">
                    <h2>{columnLabels[column]} {deals.length}</h2>
                    {avg !== null && <span className="sales-muted">평균 {avg}일</span>}
                  </header>
                  <p className="sales-guide">{columnGuides(board.settings.followUpDays)[column]}</p>
                  {shown.map(card)}
                  {!deals.length && <p className="sales-empty">비어 있어요</p>}
                  {deals.length > SHOW && (
                    <button type="button" className="sales-more" onClick={() => setExpanded({ ...expanded, [column]: !expanded[column] })}>
                      {expanded[column] ? "접기" : `${deals.length - SHOW}곳 더 보기`}
                    </button>
                  )}
                </section>
              );
            })}
            <section className="sales-column sales-column-lost" aria-label={`무산 ${lost.length}곳`} data-open={lostOpen || undefined} {...dropProps("lost")}>
              <h2>무산 {lost.length}</h2>
              <p className="sales-guide">{columnGuides(board.settings.followUpDays).lost}</p>
              <Button variant="outline" size="sm" onClick={() => setLostOpen(!lostOpen)}>{lostOpen ? "접기" : "펼치기"}</Button>
              {lostOpen && lost.map(card)}
            </section>
          </div>
        )}
      </main>
      {board && moving && (
        <MoveDialog
          open
          company={moving.deal.company.name}
          column={moving.column}
          initial={board.moveDefaults[moving.column]}
          hasFutureMeeting={Boolean(moving.deal.nextMeetingAt)}
          onClose={() => setMoving(null)}
          onSubmit={async (input) => {
            const before = board;
            // 먼저 옮겨 보이고 저장한다. 실패하면 되돌린다.
            setBoard({ ...board, deals: board.deals.map((d) => (d.id === moving.deal.id ? { ...d, column: input.column } : d)) });
            try {
              await api.move(moving.deal.id, input);
              toast.success(`${moving.deal.company.name}을(를) ${columnLabels[input.column]}(으)로 옮겼어요.`);
              await reload();
            } catch (e) {
              setBoard(before);
              throw e;
            }
          }}
        />
      )}
      {assigning && people && (
        <AssignDialog
          open
          kind="owner"
          company={assigning.company.name}
          members={people.members}
          current={assigning.owner}
          onClose={() => setAssigning(null)}
          onSubmit={async (id) => {
            await api.patch(assigning.id, { ownerId: id });
            toast.success("담당자를 바꿨어요.");
            await reload();
          }}
        />
      )}
      {board && (
        <ProjectDialog company={project?.company ?? null} quarter={board.season} onClose={() => setProject(null)} onCreated={() => void reload()} />
      )}
    </AppShell>
  );
}
