import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { PersonName } from "@/components/ui/person-avatar";
import { EngagementDialog } from "../listup/review/CrmDialogs";
import { AssignDialog, NextActionDialog, copyText } from "./SalesDialogs";
import { SeasonPicker, GoalCard, SalesTabs } from "./SalesParts";
import {
  actionOf,
  meetingLabel,
  salesPath,
  sectionMeta,
  sectionRule,
  templates,
  whenOf,
  type Deal,
  ownersOf,
  ownersLabel,
} from "./salesApi";
import { useSales } from "./useSales";

const SHOW = 5;

// ① 오늘 할 일 — 대외협력 → 수주 관리의 첫 탭(파이프라인·기업 탭과 함께). 시즌 목표·퍼널과 규칙으로 고른 할 일 칸(기한 지남·미팅 준비·미팅 후속·멈춘 곳).
export function SalesHome() {
  const role = useAppRole();
  const { api, board, error, reload, season, pickSeason, people } = useSales();
  const [done, setDone] = useState<Deal | null>(null);
  const [assign, setAssign] = useState<Deal | null>(null);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const byId = new Map(board?.deals.map((d) => [d.id, d]));
  // 오늘 할 일은 지금 움직일 것만: 멈춘 곳(다음 할 일 없음)은 파이프라인에서 정리한다.
  const sections = (board?.sections ?? [])
    .filter((s) => s.key !== "stale")
    .map((s) => ({ ...s, deals: s.ids.map((id) => byId.get(id)!).filter(Boolean) }))
    .filter((s) => s.deals.length > 0);
  // 탭 숫자 = '기한 지남 · 오늘' 칸(사이드바 배지와 같은 규칙). 미팅 준비·후속·멈춘 곳은 각 칸에만 센다.
  const dueCount = sections.find((s) => s.key === "today")?.deals.length ?? 0;
  const photoOf = (id: string) => people?.members.find((m) => m.id === id)?.photo;

  const primary = (deal: Deal) => {
    const t = templates(deal.company.name, deal.counterpart?.name ?? null);
    switch (deal.primary?.kind) {
      case "sms": return void copyText(t.sms.text, "문자");
      case "call":
        if (deal.counterpart?.phone) window.location.href = `tel:${deal.counterpart.phone}`;
        else toast.error("상대 담당자 전화번호가 없어요. 컨택 상세에서 추가해 주세요.");
        return;
      case "mail": return void copyText(t.followUp.text, "팔로업 메일");
      case "thanks": return void copyText(t.thanks.text, "감사 메일");
      case "assign": return setAssign(deal);
      case "plan": return setDone(deal);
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
              <Button disabled={!people} onClick={() => setAdding(true)}><Plus size={15} /> 컨택 추가</Button>
            </div>
          }
        />
        <SalesTabs current="home" season={season} count={board ? dueCount : undefined} />
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!board && !error && <Skeleton className="h-40 w-full" />}
        {board && (
          <>
            <GoalCard
              compact
              board={board}
              onSaveSettings={async (next) => {
                try {
                  await api.saveSettings(next);
                  toast.success("목표를 바꿨습니다.");
                  await reload();
                } catch (failure) {
                  toast.error(failure instanceof Error ? failure.message : "저장하지 못했습니다.");
                  throw failure;
                }
              }}
            />
            <div className="sales-columns">
              <div className="sales-main">
                {!sections.length && <p className="sales-card sales-empty">오늘 할 일이 없어요. 새로 연락할 곳은 재컨택할 곳에서 고를 수 있어요.</p>}
                {sections.map((s) => {
                  const meta = sectionMeta[s.key];
                  const shown = expanded[s.key] ? s.deals : s.deals.slice(0, SHOW);
                  return (
                    <section key={s.key} className="sales-card sales-queue" aria-label={meta.title}>
                      <header className="sales-queue-head">
                        <span className="sales-dot" data-tone={meta.tone} aria-hidden />
                        <h2 title={sectionRule(s.key, board.settings.followUpDays)}>{meta.title}</h2>
                        <span className="sales-queue-count">{s.deals.length}</span>
                      </header>
                      {shown.map((deal) => {
                        const when = whenOf(deal, board.today);
                        return (
                          <div key={deal.id} className="sales-row">
                            <div className="sales-row-body">
                              <div className="sales-row-title">
                                <Link to={salesPath.deal(deal.company.id, deal.id)} className="sales-company" title={deal.company.name}>{deal.company.name}</Link>
                                <span className="sales-muted sales-row-owner"><PersonName name={ownersLabel(deal)} photo={photoOf(deal.owner.id)} size={16} /></span>
                              </div>
                              <span className="sales-row-action sales-clamp" title={actionOf(deal)}>{actionOf(deal)}</span>
                              <span className="sales-when" data-tone={when.tone}>{when.text}</span>
                            </div>
                            <div className="sales-row-buttons">
                              {deal.primary && <Button variant="outline" size="sm" onClick={() => primary(deal)}>{deal.primary.label}</Button>}
                              {deal.primary?.kind !== "plan" && <Button size="sm" onClick={() => setDone(deal)}>완료</Button>}
                            </div>
                          </div>
                        );
                      })}
                      {s.deals.length > SHOW && (
                        <button type="button" className="sales-more" onClick={() => setExpanded({ ...expanded, [s.key]: !expanded[s.key] })}>
                          {expanded[s.key] ? "접기" : `${s.deals.length - SHOW}곳 더 보기`}
                        </button>
                      )}
                    </section>
                  );
                })}
              </div>
              <aside className="sales-side">
                <section className="sales-card sales-side-card" aria-label="이번 주 미팅">
                  <h2>이번 주 미팅</h2>
                  {!board.meetings.length && <p className="sales-muted">이번 주 미팅이 없어요.</p>}
                  {board.meetings.map((m) => {
                    const d = new Date(m.occurredAt);
                    return (
                      <Link key={m.id} to={salesPath.deal(m.company.id, m.engagementId)} className="sales-meeting">
                        <div className="sales-meeting-day">
                          <span>{"일월화수목금토"[d.getDay()]}</span>
                          <strong>{d.getDate()}</strong>
                        </div>
                        <div className="sales-meeting-body">
                          <strong className="sales-ellipsis" title={m.company.name}>{m.company.name} · {meetingLabel(m.occurredAt).split(" ").pop()}</strong>
                          <span className="sales-muted">{m.attendees.length ? `${m.attendees[0]}${m.attendees.length > 1 ? ` 외 ${m.attendees.length - 1}명` : ""}` : (m.owner ?? "참석자 미정")}</span>
                          <span className="sales-when" data-tone={m.researcher ? "success" : "danger"}>{m.researcher ? `사전조사 ${m.researcher}` : "사전조사 담당자 없음"}</span>
                        </div>
                      </Link>
                    );
                  })}
                </section>
              </aside>
            </div>
          </>
        )}
      </main>
      {board && done && (
        <NextActionDialog
          open
          title={done.nextAction ? `${done.company.name} — 완료` : `${done.company.name} — 다음 할 일 정하기`}
          description={done.nextAction ? `"${done.nextAction}"을(를) 기록으로 남기고 다음 할 일을 정해요.` : "날짜를 정해 두면 그날 오늘 할 일에 올라와요."}
          initial={done.suggestion}
          withNote={Boolean(done.nextAction)}
          onClose={() => setDone(null)}
          onSubmit={async (v) => {
            await api.complete(done.id, { nextAction: v.action, nextActionDueDate: v.dueDate, note: v.note || null });
            toast.success(`${done.company.name}: 다음 할 일 ${v.dueDate}`);
            await reload();
          }}
        />
      )}
      {assign && people && (
        <AssignDialog
          open
          kind="researcher"
          company={assign.company.name}
          members={people.members}
          current={assign.researcher ? [assign.researcher] : []}
          onClose={() => setAssign(null)}
          onSubmit={async (ids) => {
            await api.patch(assign.id, { researcherId: ids[0] });
            toast.success("사전조사 담당자를 배정했어요.");
            await reload();
          }}
        />
      )}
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

