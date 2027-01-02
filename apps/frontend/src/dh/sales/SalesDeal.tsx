import { LoadingScreen } from "@/lib/LoadingScreen";
import { useDhParams } from "@/dh/dhRoutes";
import "@/design-system/workspace.css";
import "@/design-system/globals.css";
import "../listup/review/crm.css";
import "./sales.css";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight, ArrowUpRight, BellPlus, BellRing, CalendarDays, ChevronDown, CircleX, ExternalLink, Mail, MessageSquareText, NotebookPen,
  Pencil, Phone, PhoneCall, Search, Send, Trash2, UserRound, type LucideIcon,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { Button } from "@/components/ui/button";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { HeaderIconButton } from "@/components/ui/header-icon-button";
import { PageHeader } from "@/components/ui/page-header";
import { PersonName } from "@/components/ui/person-avatar";
import { ProjectThumbnail } from "@/projects/components/ProjectThumbnail";
import { CompanyName } from "@/components/ui/company-logo";
import { activityLabels, localDate, localDateTime, sourceLabels, type Activity, type CompanyCrm } from "../listup/review/crm";
import type { Actor } from "../listup/review/contracts";
import { AssignDialog, MoveDialog, RecontactDialog } from "./SalesDialogs";
import { PreResearchButton, PreResearchDetail } from "./PreResearchCard";
import { PrioritySelect } from "./SalesParts";
import { CompanyProfile } from "./CompanyProfile";
import { CompanyInfoCard, CounterpartPicker, EngagementsCard, InfoRow } from "./CompanyCards";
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
  type LostReason,
  type SalesBoard,
  type SalesColumn,
  type CompanyProfileData,
  ownersOf,
  ownersLabel,
  shortDay,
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

// ③ 컨택 상세 — 한 컨택의 단계·사전조사·타임라인·담당자·상대 담당자·기업 이력.
// 같은 내용은 한 번만 보인다: 소개는 사전조사, 사람·연락처·홈페이지는 기업 정보. 값은 눌러서 바로 고친다(따로 '바꾸기' 버튼 없음).
export function SalesDeal() {
  const navigate = useNavigate();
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
  const [allActivities, setAllActivities] = useState(false);
  const [editingActivity, setEditingActivity] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | "done" | "plan" | "note" | "log" | "template" | "lost" | "researcher" | "owner" | "recontact">(null);
  const [moveTo, setMoveTo] = useState<SalesColumn | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmation();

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
      setError(e instanceof Error ? e.message : "컨택을 불러오지 못했어요.");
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
  const photoOf = (memberId: string) => crm?.photos?.[memberId] ?? people?.members.find((m) => m.id === memberId)?.photo;
  const activities = (crm?.activities ?? []).filter((a) => a.engagementId === id);
  const recent = [...activities].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const shownActivities = allActivities ? recent : recent.slice(0, RECENT);
  const editing = activities.find((a) => a.id === editingActivity) ?? null;
  const deal = board?.deals.find((d) => d.id === id) ?? null;
  const now = Date.now();
  const meetings = activities.filter((a) => a.type === "meeting").map((a) => a.occurredAt).sort();
  const future = meetings.find((m) => Date.parse(m) > now) ?? null;
  const pastMeeting = [...meetings].reverse().find((m) => Date.parse(m) <= now) ?? null;
  const column = deal?.column ?? (engagement ? columnOf(engagement.stage, Boolean(future), Boolean(pastMeeting)) : "contacted");
  const today = board?.today ?? new Date().toISOString().slice(0, 10);
  const contact = crm?.contacts.find((c) => c.id === engagement?.counterpart?.id) ?? null;
  const lastTouch = deal?.lastTouchAt ?? engagement?.startedAt;
  const recontactSet = Boolean(engagement?.recontactOn && engagement.recontactOn >= localDate());
  const website = profile?.website ?? crm?.company.websiteUrl ?? null;
  const companyDomain = crm?.company.domain ?? website;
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

  return (
    <AppShell role={role} current="dhSales">
      <main className="sales-page sales-deal-page">
        {confirmDialog}
        {error && <WorkspaceError message={error} onRetry={() => void reload()} />}
        {!crm && !error && <LoadingScreen inline />}
        {crm && id && !engagement && <WorkspaceError message="이 컨택을 찾지 못했어요. 합쳐졌거나 지워졌을 수 있어요." />}
        {crm && !id && !crm.engagements.length && (
          <>
            <PageHeader eyebrow={<Link to={salesPath.home()} className="sales-back">← 수주 관리</Link>} title={<CompanyName className="company-name--title" name={crm.company.name} domain={companyDomain} size={32} />} />
            <div className="sales-columns">
              <div className="sales-main">
                <CompanyProfile profile={profile} loading={profile === undefined} description={crm.company.description} site={false} />
              </div>
              <aside className="sales-side">
                <CompanyInfoCard api={api} crm={crm} website={website} onChanged={reload} />
                <PastProjects projects={projects} />
                <EngagementsCard api={api} crm={crm} currentId={null} actor={people?.me ?? null} members={people?.members ?? []} />
              </aside>
            </div>
          </>
        )}
        {crm && engagement && (
          <>
            <PageHeader
              eyebrow={<Link to={salesPath.home(seasonOfQuarter(engagement.targetQuarter ?? null))} className="sales-back">← 수주 관리</Link>}
              title={<CompanyName className="company-name--title" name={crm.company.name} domain={companyDomain} size={32} />}
              subtitle={
                <div className="sales-deal-meta-line">
                  {engagement.targetQuarter && <WorkspaceStatus tone="info">{seasonOfQuarter(engagement.targetQuarter)}</WorkspaceStatus>}
                  <PrioritySelect
                    label="우선순위"
                    value={engagement.priority}
                    onSave={async (priority) => {
                      await api.patch(id, { priority });
                      setCrm((c) => c && { ...c, engagements: c.engagements.map((x) => (x.id === id ? { ...x, priority } : x)) });
                    }}
                  />
                  {column === "lost" && <WorkspaceStatus tone="danger">무산</WorkspaceStatus>}
                  {lastTouch && <span>마지막 연락 {daysAgo(lastTouch)}일 전</span>}
                </div>
              }
              actions={
                <>
                  {engagement.notionUrl && (
                    <HeaderIconButton icon={ExternalLink} label="노션에서 열기" onClick={() => window.open(engagement.notionUrl!, "_blank", "noopener,noreferrer")} />
                  )}
                  {!recontactSet && <HeaderIconButton icon={BellPlus} label="재연락 알림" onClick={() => setDialog("recontact")} />}
                  {column !== "lost" && <HeaderIconButton danger icon={CircleX} label="무산 처리" onClick={() => setDialog("lost")} />}
                  {/* 실수로 만든 컨택(기록·노션 행 없음)은 무산 대신 지운다. */}
                  {!engagement.notionUrl && engagement.source !== "outbound_bot" && activities.every((a) => a.type === "stage_change") && (
                    <HeaderIconButton
                      danger
                      icon={Trash2}
                      label="컨택 지우기"
                      onClick={async () => {
                        if (!(await confirm({ title: `${crm.company.name} 컨택을 지울까요?`, description: "실수로 만든 컨택일 때만 쓰세요.", okText: "지우기", danger: true }))) return;
                        try {
                          await api.crm.deleteEngagement(engagement.id);
                          toast.success("컨택을 지웠어요.");
                          navigate(salesPath.home(seasonOfQuarter(engagement.targetQuarter ?? null)));
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "지우지 못했어요.");
                        }
                      }}
                    />
                  )}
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
                          ? state === "current" ? "지금" : ""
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
                <CompanyProfile
                  profile={profile}
                  loading={profile === undefined}
                  description={crm.company.description}
                  site={false}
                  actions={<PreResearchButton api={api} engagementId={id} done={Boolean(engagement.preResearch)} onDone={() => void reload()} />}
                  detail={engagement.preResearch && <PreResearchDetail value={engagement.preResearch} at={engagement.preResearchAt ?? null} />}
                />
                <section className="sales-timeline" aria-label="타임라인">
                  <div className="sales-side-head">
                    <h2>타임라인</h2>
                    <div className="sales-head-actions">
                      <HeaderIconButton icon={NotebookPen} label="메모" onClick={() => setDialog("note")} />
                      <HeaderIconButton icon={PhoneCall} label="통화·메일 기록" onClick={() => setDialog("log")} />
                    </div>
                  </div>
                  {engagement.latestStatus && <TimelineItem icon={MessageSquareText} title="최근 상태" body={engagement.latestStatus} />}
                  {engagement.notes && <TimelineItem icon={NotebookPen} title="주제 및 특이사항" body={engagement.notes} />}
                  {shownActivities.map((a) => (
                    <ActivityRow
                      key={a.id}
                      activity={a}
                      photoOf={photoOf}
                      // 관리자·팀장은 모든 기록, 팀원은 자기가 쓴 기록만 고친다(단계 변경은 자동 기록이라 못 고친다).
                      onEdit={a.type !== "stage_change" && (crm.canManage === true || a.author.id === crm.viewerId) ? () => setEditingActivity(a.id) : undefined}
                    />
                  ))}
                  {(allActivities || recent.length <= RECENT) && (
                    <TimelineItem icon={Send} title={`첫 연락 · ${day(engagement.startedAt)}`} body={sourceLabels[engagement.source]} />
                  )}
                  {recent.length > RECENT && (
                    <button type="button" className="sales-tl-more" aria-expanded={allActivities} onClick={() => setAllActivities(!allActivities)}>
                      <ChevronDown aria-hidden /> {allActivities ? "접기" : `전체 ${recent.length}개`}
                    </button>
                  )}
                </section>
              </div>

              <aside className="sales-side">
                <CompanyInfoCard api={api} crm={crm} website={website} onChanged={reload}>
                  <InfoRow icon={UserRound} label="담당자" disabled={!people} onClick={() => setDialog("owner")}>
                    {ownersOf(engagement).map((o) => <PersonName key={o.id} name={o.name} photo={photoOf(o.id)} size={20} />)}
                  </InfoRow>
                  <InfoRow icon={Search} label="사전조사" disabled={!people} onClick={() => setDialog("researcher")}>
                    {engagement.researcher ? (
                      <PersonName name={engagement.researcher.name} photo={photoOf(engagement.researcher.id)} size={20} />
                    ) : (
                      <span className="sales-info-empty" data-tone={column === "meeting" ? "danger" : undefined}>비어 있음</span>
                    )}
                  </InfoRow>
                  <CounterpartPicker api={api} crm={crm} engagement={engagement} onChanged={reload} />
                  {contact?.email && <InfoRow icon={Mail} label="메일"><a href={`mailto:${contact.email}`}>{contact.email}</a></InfoRow>}
                  {contact?.phone && <InfoRow icon={Phone} label="전화"><a href={`tel:${contact.phone}`}>{contact.phone}</a></InfoRow>}
                  {recontactSet && (
                    <InfoRow icon={BellRing} label="재연락" onClick={() => setDialog("recontact")}>{shortDay(engagement.recontactOn!)}</InfoRow>
                  )}
                  {column === "lost" && (
                    <InfoRow icon={CircleX} label="무산 사유">{engagement.lostReason ? lostReasonLabels[engagement.lostReason as LostReason] : "미기록"}</InfoRow>
                  )}
                </CompanyInfoCard>
                <PastProjects projects={projects} />
                <EngagementsCard api={api} crm={crm} currentId={id} actor={people?.me ?? null} members={people?.members ?? []} />
              </aside>
            </div>
          </>
        )}
      </main>

      {engagement && (
        <>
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
          <RecontactDialog
            open={dialog === "recontact"}
            company={crm?.company.name ?? ""}
            initial={engagement.recontactOn ?? null}
            onClose={() => setDialog(null)}
            onSubmit={async (date) => {
              await api.recontact(engagement.id, date);
              setCrm((c) => c && { ...c, engagements: c.engagements.map((x) => (x.id === engagement.id ? { ...x, recontactOn: date } : x)) });
              toast.success(`${shortDay(date)}에 재연락 알림을 걸었어요.`);
            }}
          />
          <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditingActivity(null)}>
            <DialogContent className="ds-workspace crm-dialog" aria-describedby={undefined}>
              <DialogHeader>
                <DialogTitle>기록</DialogTitle>
              </DialogHeader>
              {editing && (
                <ActivityForm
                  key={editing.id}
                  crm={crm!}
                  members={people?.members ?? []}
                  activity={editing}
                  onCancel={() => setEditingActivity(null)}
                  onSave={async (_engagementId, input) => {
                    await api.crm.updateActivity(editing.id, input);
                    toast.success("기록을 고쳤어요.");
                    setEditingActivity(null);
                    await reload();
                  }}
                  onDelete={async () => {
                    if (!(await confirm({ title: "이 기록을 삭제할까요?", description: "되돌릴 수 없어요.", okText: "삭제", danger: true }))) return;
                    try {
                      await api.crm.deleteActivity(editing.id);
                      toast.success("기록을 삭제했어요.");
                      setEditingActivity(null);
                      await reload();
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : "지우지 못했어요.");
                    }
                  }}
                />
              )}
            </DialogContent>
          </Dialog>
          <ActivityDialog open={dialog === "note" || dialog === "log"} kind={dialog === "note" ? "note" : "log"} onClose={() => setDialog(null)} onSubmit={add} />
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

/** 처음에 보이는 타임라인 기록 수. */
const RECENT = 5;

/** 이 기업과 한 지난 프로젝트. 없으면 구역째 숨긴다. */
function PastProjects({ projects }: { projects: Project[] }) {
  if (!projects.length) return null;
  return (
    <section className="sales-side-card" aria-label="지난 프로젝트">
      <h2>지난 프로젝트</h2>
      <div className="sales-info">
        {projects.map((p) => {
          const body = (
            <>
              <ProjectThumbnail className="sales-project-thumb" project={{ title: p.title, thumbnailUrl: p.thumbnailUrl ?? null }} />
              <span className="sales-project-title">{p.title}</span>
              {p.year && <span className="sales-info-value">{String(p.year).slice(2)}-{p.quarter}Q</span>}
            </>
          );
          return p.notionPageId ? (
            <Link key={p.id} className="sales-info-row" to={`/dh/projects/${p.notionPageId}`}>{body}</Link>
          ) : (
            <div key={p.id} className="sales-info-row">{body}</div>
          );
        })}
      </div>
    </section>
  );
}

const activityIcons: Record<Activity["type"], LucideIcon> = { note: NotebookPen, meeting: CalendarDays, call: Phone, email: Mail, stage_change: ArrowRight };

/** 타임라인 한 줄. href면 그 주소를 새 창으로, onClick이면 고치는 창을 연다. 둘 다 있으면 줄은 주소로 가고 연필은 올렸을 때만 뜬다. */
function TimelineItem({ icon: Icon, tone, title, body, people, href, onClick }: { icon: LucideIcon; tone?: "info"; title: string; body?: string | null; people?: ReactNode; href?: string | null; onClick?: () => void }) {
  const content = (
    <>
      <Icon className="sales-tl-icon" data-tone={tone} aria-hidden />
      <span className="sales-tl-text">
        <strong>{title}{href && <ArrowUpRight aria-label="메일함에서 열기" />}</strong>
        {body && <span>{body}</span>}
        {people && <span className="sales-tl-people">{people}</span>}
      </span>
    </>
  );
  return (
    <div className="sales-tl-row">
      {href ? (
        <a className="sales-tl" href={href} target="_blank" rel="noreferrer">{content}</a>
      ) : onClick ? (
        <button type="button" className="sales-tl" onClick={onClick}>{content}</button>
      ) : (
        <div className="sales-tl">{content}</div>
      )}
      {href && onClick && (
        <Button variant="ghost" size="icon-sm" className="sales-tl-edit" aria-label="기록 고치기" title="수정" onClick={onClick}>
          <Pencil aria-hidden />
        </Button>
      )}
    </div>
  );
}
function ActivityRow({ activity: a, photoOf, onEdit }: { activity: Activity; photoOf: (id: string) => string | null | undefined; onEdit?: () => void }) {
  const title =
    a.type === "meeting"
      ? `${Date.parse(a.occurredAt) > Date.now() ? "미팅 예정" : "미팅"} · ${meetingLabel(a.occurredAt)}`
      : a.type === "stage_change"
        ? `단계 변경 · ${stageName(a.fromStage)} → ${stageName(a.toStage)}`
        : `${activityLabels[a.type]} · ${meetingLabel(a.occurredAt)}`;
  const body =
    a.type === "meeting"
      ? [a.body === "노션 미팅" ? "노션에서 가져옴" : a.body, a.location].filter(Boolean).join(" · ")
      : a.type === "stage_change"
        ? null
        : a.body;
  // 미팅은 참석자, 나머지는 기록한 사람.
  const people = a.type === "meeting" ? a.ourAttendees : [a.author];
  return (
    <TimelineItem
      icon={activityIcons[a.type]}
      tone={a.type === "meeting" ? "info" : undefined}
      title={title}
      body={body}
      people={people.length > 0 && people.map((p) => <PersonName key={p.id} name={p.name} photo={photoOf(p.id)} size={16} />)}
      href={a.mailUrl}
      onClick={onEdit}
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
      <DialogContent className="ds-workspace crm-dialog" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{kind === "note" ? "메모" : "통화·메일 기록"}</DialogTitle>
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
              toast.error(err instanceof Error ? err.message : "남기지 못했어요.");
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

