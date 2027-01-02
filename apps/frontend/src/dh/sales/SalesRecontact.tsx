import { LoadingScreen } from "@/lib/LoadingScreen";
import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { CompanyLogo } from "@/components/ui/company-logo";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { EngagementDialog } from "../listup/review/CrmDialogs";
import { localDate } from "../listup/review/crm";
import { SeasonPicker, SalesTabs } from "./SalesParts";
import type { SalesBoard } from "./salesApi";
import { useSales } from "./useSales";

// ③ 재컨택할 곳 — 대협 수주 시도 ② 과거 기업 재컨택(노션 Company_DB "유의미한 컨택").
// 프로젝트·미팅·답장이 있었던 기업 중 이번 시즌 컨택이 없는 곳. 한 줄에 기업·접점·지난 담당자, 버튼 하나.
const REASON = { project: "프로젝트", meeting: "미팅", reply: "답장" } as const;
type Item = SalesBoard["rehire"][number];

/** 마지막 접점 시즌(예: 26-3Q)별로 묶어 최근 시즌부터. 시즌을 모르면 맨 뒤. */
function groupByQuarter(items: Item[]): [string, Item[]][] {
  const groups = new Map<string, Item[]>();
  for (const r of items) {
    const key = r.last ?? "시즌 미기록";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].sort(([a], [b]) => (a === "시즌 미기록" ? 1 : b === "시즌 미기록" ? -1 : b.localeCompare(a)));
}

export function SalesRecontact() {
  const role = useAppRole();
  const { api, board, error, reload, season, pickSeason, people } = useSales();
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const start = async (r: Item) => {
    if (!board || !people) return;
    const repeat = r.reason === "project";
    // 재수주는 대외협력팀장의 몫(처음 컨택한 사람과 상관없이). 재컨택은 누른 사람이 맡는다.
    // 담당자는 지금 대외협력 팀원만 될 수 있다. 맡을 사람이 없으면 컨택 추가 창에서 고른다.
    const lead = people.members.find((m) => m.lead);
    const ownerId = repeat && lead ? lead.id : people.members.some((m) => m.id === people.me.id) ? people.me.id : null;
    if (!ownerId) return setAdding(true);
    setBusy(r.company.id);
    try {
      // 지난 담당자를 이번 컨택 상대로 그대로 잇는다(현직자 메일로 바로 연락).
      const created = await api.crm.createEngagement({
        company: { id: r.company.id },
        source: repeat ? "repeat" : "other",
        ownerId,
        counterpart: r.counterpart ? { contactId: r.counterpart.contactId } : null,
        startedAt: localDate(),
        stage: "contacted",
        targetQuarterId: board.quarterIds[board.season] ?? null,
      });
      // 잘못 눌렀으면 바로 되돌린다(아무 기록 없는 새 컨택이라 지워도 된다).
      toast.success(`${r.company.name} 컨택을 만들었어요${repeat && lead ? ` (담당 ${lead.name})` : ""}.`, {
        action: {
          label: "되돌리기",
          onClick: () =>
            void api.crm.deleteEngagement(created.id).then(
              () => { toast.success("되돌렸어요."); return reload(); },
              (e) => toast.error(e instanceof Error ? e.message : "되돌리지 못했어요."),
            ),
        },
      });
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "컨택을 만들지 못했어요.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page">
        <PageHeader
          eyebrow="DH"
          title="수주 관리"
          actions={
            <div className="sales-actions">
              {board && <SeasonPicker seasons={board.seasons} value={board.season} onChange={pickSeason} />}
              <HeaderIconButton primary icon={Plus} label="컨택 추가" disabled={!people} onClick={() => setAdding(true)} />
            </div>
          }
        />
        <SalesTabs current="recontact" season={season} />
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!board && !error && <LoadingScreen inline />}
        {board && (
          <section className="sales-card sales-recontact" aria-label="재컨택할 곳">
            {!board.rehire.length && <p className="sales-empty">모두 이번 시즌 컨택이 있어요.</p>}
            {/* 분기별로 접는다. 처음엔 가장 최근 분기만 펼친다. */}
            {groupByQuarter(board.rehire).map(([quarter, items], index) => (
              <details key={quarter} className="sales-recontact-group" open={index === 0}>
                <summary><h3>{quarter} <span>{items.length}</span></h3></summary>
                <div className="sales-recontact-grid">
                  {items.map((r) => (
                    <article key={r.company.id} className="sales-recontact-card">
                      <CompanyLogo name={r.company.name} domain={r.company.domain} size={36} />
                      <div className="sales-recontact-body">
                        <strong className="sales-ellipsis" title={r.company.name}>{r.company.name}</strong>
                        <span className="sales-recontact-meta">
                          <span className="sales-recontact-reason" data-reason={r.reason}>{REASON[r.reason]}</span>
                          {r.counterpart && <span className="sales-ellipsis">지난 담당자 {r.counterpart.name}</span>}
                        </span>
                      </div>
                      <Button variant="outline" size="sm" disabled={!people || busy === r.company.id} onClick={() => void start(r)}>
                        컨택 시작
                      </Button>
                    </article>
                  ))}
                </div>
              </details>
            ))}
          </section>
        )}
      </main>
      {people && (
        <EngagementDialog
          open={adding}
          onOpenChange={setAdding}
          api={api.crm}
          members={people.members}
          actor={people.me}
          searchCompanies={(q) => api.searchCompanies(q)}
          onCreated={() => void reload()}
        />
      )}
    </AppShell>
  );
}
