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
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { PersonName } from "@/components/ui/person-avatar";
import { LiveNumber } from "@/components/ui/live-number";
import { EngagementDialog } from "../listup/review/CrmDialogs";
import { localDate } from "../listup/review/crm";
import { AssignDialog, NextActionDialog, copyText } from "./SalesDialogs";
import { PrioritySelect, SeasonPicker, GoalCard, SalesTabs } from "./SalesParts";
import {
  actionOf,
  meetingLabel,
  salesPath,
  sectionMeta,
  sectionRule,
  shortSource,
  templates,
  whenOf,
  type Deal,
} from "./salesApi";
import { useSales } from "./useSales";

const SHOW = 5;

// ① 오늘 할 일 — 대외협력 → 수주 관리의 첫 탭(파이프라인·기업 탭과 함께). 시즌 목표·퍼널과 규칙으로 고른 할 일 칸(기한 지남·미팅 준비·미팅 후속·멈춘 곳).
export function SalesHome() {
  const role = useAppRole();
  const { api, board, setBoard, error, reload, season, pickSeason, people } = useSales();
  const [done, setDone] = useState<Deal | null>(null);
  const [assign, setAssign] = useState<Deal | null>(null);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [showAllRehire, setShowAllRehire] = useState(false);

  const byId = new Map(board?.deals.map((d) => [d.id, d]));
  const sections = board?.sections.map((s) => ({ ...s, deals: s.ids.map((id) => byId.get(id)!).filter(Boolean) })) ?? [];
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
                {sections.map((s) => {
                  const meta = sectionMeta[s.key];
                  const shown = expanded[s.key] ? s.deals : s.deals.slice(0, SHOW);
                  return (
                    <section key={s.key} className="sales-card sales-queue" aria-label={meta.title}>
                      <header className="sales-queue-head">
                        <span className="sales-dot" data-tone={meta.tone} aria-hidden />
                        <h2>{meta.title}</h2>
                        <span className="sales-muted">{sectionRule(s.key, board.settings.followUpDays)}</span>
                        <span className="sales-queue-count">{s.deals.length}</span>
                      </header>
                      {!s.deals.length && <p className="sales-empty">다 처리했어요.</p>}
                      {shown.map((deal) => {
                        const when = whenOf(deal, board.today);
                        return (
                          <div key={deal.id} className="sales-row">
                            <div className="sales-row-body">
                              <div className="sales-row-title">
                                <Link to={salesPath.deal(deal.company.id, deal.id)} className="sales-company" title={deal.company.name}>{deal.company.name}</Link>
                                <WorkspaceStatus tone="info">{shortSource[deal.source]}</WorkspaceStatus>
                                <PrioritySelect
                                  compact
                                  label={`${deal.company.name} 우선순위`}
                                  value={deal.priority}
                                  onSave={async (priority) => {
                                    await api.patch(deal.id, { priority });
                                    setBoard((b) => b && { ...b, deals: b.deals.map((d) => (d.id === deal.id ? { ...d, priority } : d)) });
                                  }}
                                />
                                <span className="sales-muted">{stageText(deal)}</span>
                                <span className="sales-muted sales-row-owner"><PersonName name={deal.owner.name} photo={photoOf(deal.owner.id)} size={16} /></span>
                              </div>
                              <span className="sales-row-action sales-clamp" title={actionOf(deal)}>{actionOf(deal)}</span>
                              <span className="sales-when" data-tone={when.tone}>{when.text}</span>
                            </div>
                            <div className="sales-row-buttons">
                              {deal.primary && <Button variant="outline" size="sm" disabled={busy === deal.id} onClick={() => primary(deal)}>{deal.primary.label}</Button>}
                              {deal.primary?.kind !== "plan" && <Button size="sm" disabled={busy === deal.id} onClick={() => setDone(deal)}>완료</Button>}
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
                <section className="sales-card sales-side-card" aria-label="재컨택할 곳">
                  <h2>재컨택할 곳 <LiveNumber value={board.rehire.length} /></h2>
                  <p className="sales-muted">프로젝트·미팅·답장이 있었던 기업 중 이번 시즌 컨택이 없는 곳 · 지난 담당자에게 바로 연락</p>
                  {!board.rehire.length && <p className="sales-muted">모두 이번 시즌 컨택이 있어요.</p>}
                  {board.rehire.slice(0, showAllRehire ? undefined : 8).map((r) => (
                    <div key={r.company.id} className="sales-rehire">
                      <span className="sales-rehire__name">
                        <span className="sales-ellipsis" title={r.company.name}>{r.company.name}</span>
                        <small className="sales-muted">
                          {REHIRE_REASON[r.reason]}
                          {r.last ? ` ${r.last}` : ""}
                          {r.counterpart ? ` · ${r.counterpart.name}` : ""}
                        </small>
                      </span>
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={!people || busy === r.company.id}
                        onClick={async () => {
                          // 담당자는 지금 대외협력 팀원만 될 수 있다. 내가 팀원이 아니면 컨택 추가 창에서 담당자를 고른다.
                          if (!people!.members.some((m) => m.id === people!.me.id)) return setAdding(true);
                          setBusy(r.company.id);
                          try {
                            // 지난 담당자를 이번 컨택 상대로 그대로 잇는다(현직자 메일로 바로 연락).
                            await api.crm.createEngagement({
                              company: { id: r.company.id },
                              source: r.reason === "project" ? "repeat" : "other",
                              ownerId: people!.me.id,
                              counterpart: r.counterpart ? { contactId: r.counterpart.contactId } : null,
                              startedAt: localDate(),
                              stage: "contacted",
                              targetQuarterId: board.quarterIds[board.season] ?? null,
                              nextAction: r.counterpart
                                ? `${r.counterpart.name}님께 ${r.reason === "project" ? "재수주 제안" : "재컨택"} 메일 보내기`
                                : r.reason === "project" ? "재수주 제안 메일 보내기" : "재컨택 메일 보내기",
                              nextActionDueDate: board.today,
                            });
                            toast.success(`${r.company.name} ${r.reason === "project" ? "재수주" : "재컨택"} 컨택을 만들었어요.`);
                            await reload();
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : "컨택을 만들지 못했습니다.");
                          } finally {
                            setBusy(null);
                          }
                        }}
                      >
                        컨택 시작
                      </Button>
                    </div>
                  ))}
                  {board.rehire.length > 8 && (
                    <Button variant="ghost" size="xs" onClick={() => setShowAllRehire((v) => !v)}>
                      {showAllRehire ? "접기" : `${board.rehire.length - 8}곳 더 보기`}
                    </Button>
                  )}
                </section>
                <section className="sales-card sales-side-card" aria-label="무산 사유">
                  <h2>무산 사유 · 이번 시즌</h2>
                  {!board.lost.length && <p className="sales-muted">무산된 곳이 없어요.</p>}
                  {board.lost.map((l) => (
                    <div key={l.reason} className="sales-lost"><span className="sales-ellipsis" title={l.reason}>{l.reason}</span><strong>{l.count}</strong></div>
                  ))}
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
          current={assign.researcher}
          onClose={() => setAssign(null)}
          onSubmit={async (id) => {
            await api.patch(assign.id, { researcherId: id });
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

const stageNames = { contacted: "회신 대기", meeting: "미팅 예정", after: "미팅 후 회신 대기", won: "확정", lost: "무산" } as const;
const stageText = (deal: Deal) => stageNames[deal.column];
const REHIRE_REASON = { project: "프로젝트", meeting: "미팅", reply: "답장" } as const;
