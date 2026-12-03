import { useDhParams } from "@/dh/dhRoutes";
import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { PageHeader } from "@/components/ui/page-header";
import { PersonName } from "@/components/ui/person-avatar";
import { activityLabels, localDateTime, sourceLabels, type Activity, type CompanyCrm } from "../listup/review/crm";
import type { Actor } from "../listup/review/contracts";
import { AssignDialog, MoveDialog, NextActionDialog, copyText } from "./SalesDialogs";
import { PreResearchCard } from "./PreResearchCard";
import { PrioritySelect } from "./SalesParts";
import { CompanyProfile } from "./CompanyProfile";
import { CompanyInfoCard, CounterpartPicker, EngagementsCard } from "./CompanyCards";
import { ActivityForm } from "../listup/review/CompanyCrmPanel";
import {
  SalesApi,
  addDays,
  columnOf,
  dueLabel,
  lostReasonLabels,
  meetingLabel,
  salesPath,
  seasonOfQuarter,
  stageGuides,
  templates,
  type LostReason,
  type SalesBoard,
  type SalesColumn,
  type CompanyProfileData,
  ownersOf,
  ownersLabel,
} from "./salesApi";

type Project = Awaited<ReturnType<SalesApi["projects"]>>[number];
const steps: { key: string; label: string }[] = [
  { key: "contacted", label: "연락함" },
  { key: "replied", label: "회신 받음" },
  { key: "meeting", label: "미팅 예정" },
  { key: "after", label: "미팅 후 회신 대기" },
  { key: "won", label: "확정" },
];
const stepIndex: Record<SalesColumn, number> = { contacted: 0, replied: 1, meeting: 2, after: 3, won: 4, lost: -1 };
// 단계 막대를 눌러 옮길 칸.
const stepColumn: SalesColumn[] = ["contacted", "replied", "meeting", "after", "won"];
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const daysAgo = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000));

// ③ 컨택 상세 — 한 컨택의 단계·다음 할 일·타임라인·담당자·상대 담당자·기업 이력.
// 기업 정보·다른 컨택·활동 기록 고치기·기업 합치기는 수주 관리 기업 탭의 기업 상세에서 한다(링크로 연다).
export function SalesDeal() {
  const role = useAppRole();
  const [params, setParams] = useDhParams();
  const companyId = params.get("company") ?? "";
  const id = params.get("id") ?? "";
  const api = useMemo(() => new SalesApi(), []);
  const [crm, setCrm] = useState<CompanyCrm | null>(null);
  const [board, setBoard] = useState<SalesBoard | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [profile, setProfile] = useState<CompanyProfileData | null>();
  const [people, setPeople] = useState<{ me: Actor; members: Actor[] } | null>(null);
  const [error, setError] = useState("");
  const [editingActivity, setEditingActivity] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "done" | "plan" | "note" | "log" | "template" | "lost" | "researcher" | "owner">(null);
  const [moveTo, setMoveTo] = useState<SalesColumn | null>(null);

  const reload = useCallback(async () => {
    setError("");
    try {
      const company = await api.crm.loadCompany(companyId);
      setCrm(company);
      const e = company.engagements.find((x) => x.id === id);
      const [b, p] = await Promise.all([api.load(seasonOfQuarter(e?.targetQuarter ?? null)), api.projects(companyId)]);
      setBoard(b);
      setProjects(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : "컨택을 불러오지 못했습니다.");
    }
  }, [api, companyId, id]);
  useEffect(() => { void reload(); }, [reload]);
  // 기업만 가리킨 주소(프로젝트의 '연결된 기업' 등)는 그 기업의 가장 최근 컨택을 연다 — 기업 페이지는 이 화면 하나로.
  // 컨택이 하나도 없으면 기업 정보·이력과 컨택 추가만 보여 준다.
  useEffect(() => {
    if (id || !crm) return;
    const latest = [...crm.engagements].sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    if (latest) setParams(new URLSearchParams({ view: "sales-deal", company: companyId, id: latest.id }), { replace: true });
  }, [id, crm, companyId, setParams]);
  // "이 기업은"은 컨택과 따로 불러온다(느려도 화면을 막지 않게). 실패하면 빈 상태로 둔다.
  useEffect(() => {
    if (!companyId) return;
    void api.profile(companyId).then(setProfile, () => setProfile(null));
  }, [api, companyId]);
  useEffect(() => { void api.members().then(setPeople).catch(() => setPeople(null)); }, [api]);

  const engagement = crm?.engagements.find((e) => e.id === id) ?? null;
  const photoOf = (memberId: string) => people?.members.find((m) => m.id === memberId)?.photo;
  const activities = (crm?.activities ?? []).filter((a) => a.engagementId === id);
  const deal = board?.deals.find((d) => d.id === id) ?? null;
  const now = Date.now();
  const meetings = activities.filter((a) => a.type === "meeting").map((a) => a.occurredAt).sort();
  const future = meetings.find((m) => Date.parse(m) > now) ?? null;
  const pastMeeting = [...meetings].reverse().find((m) => Date.parse(m) <= now) ?? null;
  const column = deal?.column ?? (engagement ? columnOf(engagement.stage, Boolean(future), Boolean(pastMeeting)) : "contacted");
  const today = board?.today ?? new Date().toISOString().slice(0, 10);
  const contact = crm?.contacts.find((c) => c.id === engagement?.counterpart?.id) ?? null;
  const lastTouch = deal?.lastTouchAt ?? engagement?.startedAt;
  const suggestion = deal?.suggestion ?? board?.moveDefaults[column] ?? { action: "", dueDate: addDays(today, 4) };

  // 단계 막대의 날짜: 첫 연락 · 논의 시작(회신) · 미팅 · 지난 미팅 · 확정.
  const stageAt = (to: string) => activities.filter((a) => a.type === "stage_change" && a.toStage === to).map((a) => a.occurredAt).sort()[0] ?? null;
  const stepDates: (string | null)[] = engagement
    ? [engagement.startedAt, stageAt("discussing"), future, pastMeeting, stageAt("won")]
    : [];
  const current = stepIndex[column];

  const add = async (type: "note" | "call" | "email", body: string, occurredAt: string) => {
    await api.crm.addActivity(id, { type, body: body || null, occurredAt: new Date(occurredAt).toISOString(), location: null, ourAttendeeIds: [], theirAttendeeIds: [] });
    toast.success(`${activityLabels[type]}를 남겼어요.`);
    await reload();
  };
  const t = templates(crm?.company.name ?? "", contact?.name ?? null);

  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page sales-deal-page">
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!crm && !error && <Skeleton className="h-60 w-full" />}
        {crm && id && !engagement && <WorkspaceError message="이 컨택을 찾지 못했어요. 합쳐졌거나 지워졌을 수 있어요." />}
        {crm && !id && !crm.engagements.length && (
          <>
            <PageHeader eyebrow={<Link to={salesPath.home()} className="sales-back">← 수주 관리</Link>} title={crm.company.name} />
            <div className="sales-columns">
              <div className="sales-main">
                <section className="sales-card sales-side-card" aria-label="기업 이력">
                  <h2>기업 이력</h2>
                  {projects.length ? (
                    projects.map((p) => (
                      <span key={p.id} className="sales-muted">
                        {p.notionPageId ? <Link to={`/dh/projects/${p.notionPageId}`}>{p.title}</Link> : p.title}
                        {p.year ? ` · ${String(p.year).slice(2)}-${p.quarter}Q` : ""}
                      </span>
                    ))
                  ) : (
                    <span className="sales-muted">지난 프로젝트 없음</span>
                  )}
                </section>
              </div>
              <aside className="sales-side">
                <CompanyInfoCard api={api} crm={crm} onChanged={reload} />
                <EngagementsCard api={api} crm={crm} currentId={null} actor={people?.me ?? null} members={people?.members ?? []} />
              </aside>
            </div>
          </>
        )}
        {crm && engagement && (
          <>
            <PageHeader
              eyebrow={<Link to={salesPath.home(seasonOfQuarter(engagement.targetQuarter ?? null))} className="sales-back">← 수주 관리</Link>}
              title={crm.company.name}
              subtitle={
                <div className="sales-deal-meta-line">
                  {engagement.targetQuarter && <WorkspaceStatus tone="info">{seasonOfQuarter(engagement.targetQuarter)}</WorkspaceStatus>}
                  <WorkspaceStatus>출처: {sourceLabels[engagement.source]}</WorkspaceStatus>
                  <PrioritySelect
                    label="우선순위"
                    value={engagement.priority}
                    onSave={async (priority) => {
                      await api.patch(id, { priority });
                      setCrm((c) => c && { ...c, engagements: c.engagements.map((x) => (x.id === id ? { ...x, priority } : x)) });
                    }}
                  />
                  {column === "lost" && <WorkspaceStatus tone="danger">무산</WorkspaceStatus>}
                  <span>
                    {lastTouch ? `마지막 연락 ${daysAgo(lastTouch)}일 전` : ""}
                    {engagement.notionUrl ? <> · <a href={engagement.notionUrl} target="_blank" rel="noreferrer">노션 수주 현황과 연결됨</a></> : ""}
                  </span>
                </div>
              }
              actions={
                <>
                  <Button variant="outline" onClick={() => setDialog("note")}>메모</Button>
                  <Button variant="outline" onClick={() => setDialog("log")}>통화·메일 기록</Button>
                  <Button variant="outline" onClick={() => setDialog("template")}>템플릿 메일</Button>
                  {column !== "lost" && <Button variant="outline" className="sales-danger-button" onClick={() => setDialog("lost")}>무산 처리</Button>}
                </>
              }
            />

            {column !== "lost" && (
              <ol className="sales-steps" aria-label="단계">
                {steps.map((s, i) => {
                  const at = stepDates[i];
                  // 머문 날: 다음 단계 날짜(지난 것)까지, 지금 단계면 오늘까지. 다음 날짜를 모르면 날짜만 보인다.
                  const next = stepDates[i + 1];
                  const end = i === current ? now : next && Date.parse(next) <= now ? Date.parse(next) : null;
                  const span = at && end ? Math.max(0, Math.round((end - Date.parse(at)) / 86_400_000)) : null;
                  const state = i < current ? "done" : i === current ? "current" : "todo";
                  return (
                    <li key={s.key} data-state={state} aria-current={state === "current" ? "step" : undefined}>
                      <button
                        type="button"
                        className="sales-step-button"
                        disabled={state === "current"}
                        aria-label={`${s.label}(으)로 옮기기`}
                        onClick={() => setMoveTo(stepColumn[i]!)}
                      />
                      <strong>{s.label}</strong>
                      <span>
                        {state === "todo" || !at
                          ? state === "current" ? "지금" : "—"
                          : state === "current"
                            ? `지금 · ${s.key === "meeting" ? meetingLabel(at) : `${span}일째`}`
                            : `${day(at)}${span !== null ? ` · ${span}일` : ""}`}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}

            <div className="sales-columns">
              <div className="sales-main">
                <div className="sales-card">
                  <CompanyProfile profile={profile} loading={profile === undefined} />
                </div>
                <section className="sales-card sales-next" data-empty={!engagement.nextAction || undefined} aria-label="다음 할 일">
                  <div className="sales-next-head">
                    <h2>다음 할 일</h2>
                    {engagement.nextActionDueDate && (
                      <span className="sales-when" data-tone={engagement.nextActionDueDate < today ? "danger" : "info"}>
                        {future && column === "meeting" ? `${meetingLabel(future)} 미팅 · ` : ""}{dueLabel(engagement.nextActionDueDate, today)}
                      </span>
                    )}
                  </div>
                  {engagement.nextAction ? (
                    <p className="sales-next-text">{engagement.nextAction}</p>
                  ) : (
                    <p className="sales-next-text" data-tone="warning">다음 할 일이 없어요 — 날짜를 정하거나 무산 처리해 주세요.</p>
                  )}
                  <div className="sales-actions">
                    {engagement.nextAction ? (
                      <>
                        <Button onClick={() => setDialog("done")}>완료하고 다음 할 일 정하기</Button>
                        <Button
                          variant="outline"
                          onClick={async () => {
                            const base = engagement.nextActionDueDate && engagement.nextActionDueDate > today ? engagement.nextActionDueDate : today;
                            await api.patch(id, { nextActionDueDate: addDays(base, 3) }).catch((e) => toast.error(e instanceof Error ? e.message : "미루지 못했습니다."));
                            await reload();
                          }}
                        >
                          날짜 미루기
                        </Button>
                      </>
                    ) : (
                      <Button onClick={() => setDialog("plan")}>다음 할 일 정하기</Button>
                    )}
                  </div>
                  <div className="sales-guide-box">
                    <strong>이 단계에서 할 일</strong>
                    {stageGuides[column].map((g) => <span key={g}>· {g}</span>)}
                  </div>
                </section>

                <PreResearchCard api={api} engagementId={id} value={engagement.preResearch ?? null} at={engagement.preResearchAt ?? null} onDone={() => void reload()} />
                <section className="sales-card sales-timeline" aria-label="타임라인">
                  <h2>타임라인</h2>
                  {engagement.latestStatus && <TimelineItem tone="muted" title="메모 · 최근 상태" body={engagement.latestStatus} />}
                  {engagement.notes && <TimelineItem tone="muted" title="주제 및 특이사항" body={engagement.notes} />}
                  {[...activities].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map((a) =>
                    editingActivity === a.id ? (
                      <ActivityForm
                        key={a.id}
                        crm={crm}
                        members={people?.members ?? []}
                        activity={a}
                        onCancel={() => setEditingActivity(null)}
                        onSave={async (_engagementId, input) => {
                          await api.crm.updateActivity(a.id, input);
                          toast.success("기록을 고쳤습니다.");
                          setEditingActivity(null);
                          await reload();
                        }}
                      />
                    ) : (
                      <ActivityRow
                        key={a.id}
                        activity={a}
                        // 관리자·팀장은 모든 기록, 팀원은 자기가 쓴 기록만 고친다(단계 변경은 자동 기록이라 못 고친다).
                        canEdit={a.type !== "stage_change" && (crm.canManage === true || a.author.id === crm.viewerId)}
                        onEdit={() => setEditingActivity(a.id)}
                        onDelete={async () => {
                          if (!window.confirm("이 기록을 삭제할까요? 되돌릴 수 없습니다.")) return;
                          await api.crm.deleteActivity(a.id);
                          toast.success("기록을 삭제했습니다.");
                          await reload();
                        }}
                      />
                    ),
                  )}
                  <TimelineItem tone="muted" title={`첫 연락 · ${day(engagement.startedAt)}`} body={sourceLabels[engagement.source]} />
                </section>
              </div>

              <aside className="sales-side">
                <CompanyInfoCard api={api} crm={crm} onChanged={reload} />
                <section className="sales-card sales-side-card" aria-label="담당자">
                  <h2>담당자</h2>
                  {ownersOf(engagement).map((o) => (
                    <PersonName key={o.id} name={o.name} photo={photoOf(o.id)} />
                  ))}
                  <Button variant="outline" size="sm" disabled={!people} onClick={() => setDialog("owner")}>바꾸기</Button>
                </section>
                <section className="sales-card sales-side-card" aria-label="상대 담당자">
                  <h2>상대 담당자</h2>
                  {contact ? (
                    <>
                      <span>{contact.name}{contact.title ? ` · ${contact.title}` : ""}{contact.phone ? ` · ${contact.phone}` : ""}</span>
                      {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
                      {contact.phone && <a href={`tel:${contact.phone}`}>전화 걸기</a>}
                    </>
                  ) : (
                    <span className="sales-muted">아직 없어요.</span>
                  )}
                  <CounterpartPicker api={api} crm={crm} engagement={engagement} onChanged={reload} />
                </section>
                <section className="sales-card sales-side-card" aria-label="사전조사">
                  <h2>사전조사 담당자</h2>
                  {engagement.researcher ? (
                    <PersonName name={engagement.researcher.name} photo={photoOf(engagement.researcher.id)} />
                  ) : (
                    <span className="sales-when" data-tone={column === "meeting" ? "danger" : "muted"}>미배정</span>
                  )}
                  <Button variant="outline" size="sm" disabled={!people} onClick={() => setDialog("researcher")}>{engagement.researcher ? "바꾸기" : "배정하기"}</Button>
                </section>
                <section className="sales-card sales-side-card" aria-label="기업 이력">
                  <h2>기업 이력</h2>
                  {projects.length ? (
                    projects.map((p) => (
                      <span key={p.id} className="sales-muted">
                        {p.notionPageId ? <Link to={`/dh/projects/${p.notionPageId}`}>{p.title}</Link> : p.title}
                        {p.year ? ` · ${String(p.year).slice(2)}-${p.quarter}Q` : ""}
                      </span>
                    ))
                  ) : (
                    <span className="sales-muted">지난 프로젝트 없음 · 이번이 첫 컨택</span>
                  )}
                </section>
                <EngagementsCard api={api} crm={crm} currentId={id} actor={people?.me ?? null} members={people?.members ?? []} />
                <section className="sales-card sales-side-card" aria-label="무산될 때">
                  {column === "lost" ? (
                    <>
                      <h2>무산</h2>
                      <span>사유: {engagement.lostReason ? lostReasonLabels[engagement.lostReason as LostReason] : "미기록"}</span>
                      <span className="sales-muted">재연락 {engagement.recontactOn ?? "시점 미정"}</span>
                    </>
                  ) : (
                    <>
                      <h2>무산될 때</h2>
                      <span className="sales-muted">사유(비용 · 데이터 미적재 · 사측 사정 · 답 없음)와 재연락 시점을 꼭 남겨요. 다음 기수의 "재연락할 곳" 목록으로 넘어가요.</span>
                    </>
                  )}
                </section>
              </aside>
            </div>
          </>
        )}
      </main>

      {engagement && (
        <>
          <NextActionDialog
            open={dialog === "done" || dialog === "plan"}
            title={dialog === "done" ? "완료하고 다음 할 일 정하기" : "다음 할 일 정하기"}
            description={dialog === "done" ? `"${engagement.nextAction}"을(를) 기록으로 남겨요.` : undefined}
            initial={suggestion}
            withNote={dialog === "done"}
            onClose={() => setDialog(null)}
            onSubmit={async (v) => {
              await api.complete(id, { nextAction: v.action, nextActionDueDate: v.dueDate, note: v.note || null });
              await reload();
            }}
          />
          <MoveDialog
            open={moveTo !== null}
            company={crm!.company.name}
            column={moveTo}
            initial={board?.moveDefaults[moveTo ?? "contacted"] ?? suggestion}
            hasFutureMeeting={Boolean(future)}
            onClose={() => setMoveTo(null)}
            onSubmit={async (input) => {
              await api.move(id, input);
              toast.success("단계를 옮겼어요.");
              await reload();
            }}
          />
          <MoveDialog
            open={dialog === "lost"}
            company={crm!.company.name}
            column="lost"
            initial={suggestion}
            onClose={() => setDialog(null)}
            onSubmit={async (input) => {
              await api.move(id, input);
              toast.success("무산 처리했어요.");
              await reload();
            }}
          />
          <ActivityDialog open={dialog === "note" || dialog === "log"} kind={dialog === "note" ? "note" : "log"} onClose={() => setDialog(null)} onSubmit={add} />
          <TemplateDialog open={dialog === "template"} templates={Object.values(t)} onClose={() => setDialog(null)} />
          {people && (
            <AssignDialog
              open={dialog === "researcher" || dialog === "owner"}
              kind={dialog === "owner" ? "owner" : "researcher"}
              company={crm!.company.name}
              members={people.members}
              current={dialog === "owner" ? ownersOf(engagement) : engagement.researcher ? [engagement.researcher] : []}
              onClose={() => setDialog(null)}
              onSubmit={async (memberIds) => {
                await api.patch(id, dialog === "owner" ? { ownerIds: memberIds } : { researcherId: memberIds[0] });
                toast.success(dialog === "owner" ? "담당자를 바꿨어요." : "사전조사 담당자를 배정했어요.");
                await reload();
              }}
            />
          )}
        </>
      )}
    </AppShell>
  );
}

function TimelineItem({ tone, title, body, actions }: { tone: "info" | "muted"; title: string; body?: string | null; actions?: ReactNode }) {
  return (
    <div className="sales-tl">
      <span className="sales-tl-dot" data-tone={tone} aria-hidden />
      <div>
        <strong>
          {title}
          {actions && <span className="sales-tl-actions">{actions}</span>}
        </strong>
        {body && <span>{body}</span>}
      </div>
    </div>
  );
}
function ActivityRow({
  activity: a,
  canEdit = false,
  onEdit,
  onDelete,
}: {
  activity: Activity;
  canEdit?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const fromNotion = a.body === "노션 미팅";
  const title =
    a.type === "meeting"
      ? `${Date.parse(a.occurredAt) > Date.now() ? "미팅 예정" : "미팅"} · ${meetingLabel(a.occurredAt)}`
      : a.type === "stage_change"
        ? `단계 변경 · ${stageName(a.fromStage)} → ${stageName(a.toStage)}`
        : `${activityLabels[a.type]} · ${meetingLabel(a.occurredAt)}`;
  const body =
    a.type === "meeting"
      ? [a.ourAttendees.length ? `참석 ${a.ourAttendees.map((p) => p.name).join(", ")}` : null, fromNotion ? "노션에서 가져옴" : a.body, a.location].filter(Boolean).join(" · ")
      : a.type === "stage_change"
        ? `${a.author.name} · 자동 기록`
        : `${a.body ?? ""}${a.author ? ` — ${a.author.name}` : ""}`;
  return (
    <TimelineItem
      tone={a.type === "meeting" ? "info" : "muted"}
      title={title}
      body={body}
      actions={
        canEdit && (
          <>
            <Button variant="ghost" size="icon-xs" aria-label="기록 고치기" title="수정" onClick={onEdit}>
              <Pencil aria-hidden />
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label="기록 삭제" title="삭제" onClick={onDelete}>
              <Trash2 aria-hidden />
            </Button>
          </>
        )
      }
    />
  );
}
const stageNames: Record<string, string> = { candidate: "발굴", contacted: "연락함", discussing: "논의 중", won: "확정", completed: "프로젝트 완료", closed: "무산" };
const stageName = (s: string | null) => (s ? (stageNames[s] ?? s) : "—");

function ActivityDialog({
  open,
  kind,
  onClose,
  onSubmit,
}: {
  open: boolean;
  kind: "note" | "log";
  onClose: () => void;
  onSubmit: (type: "note" | "call" | "email", body: string, occurredAt: string) => Promise<void>;
}) {
  const [type, setType] = useState<"note" | "call" | "email">("note");
  const [body, setBody] = useState("");
  const [at, setAt] = useState(localDateTime());
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (open) {
      setType(kind === "note" ? "note" : "email");
      setBody("");
      setAt(localDateTime());
    }
  }, [open, kind]);
  const valid = type !== "note" || body.trim();
  return (
    <Dialog open={open} onOpenChange={(v) => !v && !pending && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>{kind === "note" ? "메모" : "통화·메일 기록"}</DialogTitle>
          <DialogDescription>{kind === "note" ? "메모는 노션 \"최근 상태\"에도 반영돼요." : "보낸 메일·통화한 내용을 타임라인에 남겨요."}</DialogDescription>
        </DialogHeader>
        <form
          className="crm-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid || pending) return;
            setPending(true);
            try {
              await onSubmit(type, body.trim(), at);
              onClose();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "남기지 못했습니다.");
            } finally {
              setPending(false);
            }
          }}
        >
          {kind === "log" && (
            <div className="sales-seasons" role="group" aria-label="기록 종류">
              {(["email", "call"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={type === v} onClick={() => setType(v)}>{activityLabels[v]}</button>
              ))}
            </div>
          )}
          <Field>
            <FieldLabel htmlFor="sales-activity-body" required={type === "note"}>내용</FieldLabel>
            <Textarea id="sales-activity-body" rows={4} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          {kind === "log" && (
            <Field>
              <FieldLabel htmlFor="sales-activity-at">시각</FieldLabel>
              <Input id="sales-activity-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>취소</Button>
            <Button type="submit" disabled={pending || !valid}>남기기</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TemplateDialog({ open, templates, onClose }: { open: boolean; templates: { label: string; text: string }[]; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="ds-workspace crm-dialog">
        <DialogHeader>
          <DialogTitle>템플릿 메일</DialogTitle>
          <DialogDescription>복사해서 메일·문자에 붙여 넣고, 보낸 뒤 "통화·메일 기록"으로 남겨 주세요.</DialogDescription>
        </DialogHeader>
        <div className="sales-templates">
          {templates.map((t) => (
            <section key={t.label}>
              <div className="sales-next-head">
                <strong>{t.label}</strong>
                <Button size="sm" variant="outline" onClick={() => void copyText(t.text, t.label)}>복사</Button>
              </div>
              <pre>{t.text}</pre>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
