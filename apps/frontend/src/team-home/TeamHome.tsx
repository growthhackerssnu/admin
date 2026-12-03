import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLinkIcon, PlusIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { APP_PATH, type AppKey } from "@dhbot/ui-shell";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { useNotifications } from "@/components/ui/use-notifications";
import { teamHomeApi, type HomeTeam, type OpsTask, type TeamHomeData } from "./api";
import { dayOf, dueLabel, groupByDay, shortDate, weekday, whenLabel } from "./dates";
import { TaskDialog, type TaskDraft } from "./TaskDialog";
import "./team-home.css";

// 팀 홈(/dh/home·/hr/home·/pr/home·/nut/home). 노션 팀 페이지(MEMBERS·MEETINGS·TIMELINE & TASKS·RESOURCES)를 본떴다.
// 내 할 일·앞으로 2주는 담당자인 것만(운영진 회의는 모두), 팀원·회의록·타임라인·자료는 팀 전체.
// 데이터는 백엔드 src/opsTasks.

const APP: Record<HomeTeam, AppKey> = { DH: "dhHome", HR: "hrHome", PR: "prHome", NUT: "nutHome" };
const EYEBROW: Record<HomeTeam, string> = { DH: "DH", HR: "HR · 에듀", PR: "PR", NUT: "NUT · 회장단" };

export default function TeamHome({ team }: { team: HomeTeam }) {
  const role = useAppRole();
  const counts = useNotifications();
  const [data, setData] = useState<TeamHomeData | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<TaskDraft | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await teamHomeApi.load(team));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "불러오지 못했어요.");
    }
  }, [team]);
  useEffect(() => void reload(), [reload]);

  const setStatus = async (task: OpsTask, done: boolean) => {
    try {
      await teamHomeApi.update(task.id, { status: done ? "done" : "todo" });
      if (done) toast.success(`완료: ${task.title}`, { action: { label: "되돌리기", onClick: () => void teamHomeApi.update(task.id, { status: "todo" }).then(reload) } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했어요.");
    }
    await reload();
  };

  const today = data?.today;
  return (
    <AppShell role={role} current={APP[team]}>
      <main className="team-home">
        <PageHeader
          eyebrow={EYEBROW[team]}
          title="홈"
          subtitle={today ? `${data?.cohort ? `${data.cohort}기 · ` : ""}${Number(today.slice(5, 7))}월 ${Number(today.slice(8, 10))}일 ${weekday(today)}요일` : undefined}
          actions={
            <Button type="primary" icon={<PlusIcon size="1em" />} onClick={() => setDraft({})} disabled={!data}>
              할 일 추가
            </Button>
          }
        />
        {error && <WorkspaceError message={error} onRetry={reload} />}
        {!data && !error && <Skeleton className="h-64 w-full" />}
        {data && today && (
          <div className="team-home__grid">
            <MyTasks data={data} team={team} salesCount={team === "DH" ? (counts.dhSales ?? 0) : 0} onOpen={(t) => setDraft({ task: t })} onToggle={setStatus} />
            <Upcoming data={data} onOpen={(t) => setDraft({ task: t })} />
            <Members data={data} />
            <Meetings data={data} onOpen={(t) => setDraft({ task: t })} />
            <Timeline data={data} onOpen={(t) => setDraft({ task: t })} onToggle={setStatus} />
            <Previous data={data} team={team} onCopy={(copy) => setDraft({ copy })} reload={reload} />
            <Links data={data} team={team} reload={reload} />
          </div>
        )}
      </main>
      {draft && data && (
        <TaskDialog
          draft={draft}
          people={data.people}
          me={data.me}
          onClose={() => setDraft(null)}
          onSave={async (input) => {
            if (draft.task) await teamHomeApi.update(draft.task.id, input);
            else await teamHomeApi.create(team, input);
            toast.success(draft.task ? "고쳤어요." : "추가했어요.");
            await reload();
          }}
          onDelete={
            draft.task
              ? async () => {
                  await teamHomeApi.remove(draft.task!.id);
                  toast.success("지웠어요.");
                  await reload();
                }
              : undefined
          }
        />
      )}
    </AppShell>
  );
}

function Card({ title, count, aside, wide, side, children, label }: { title: string; count?: number; aside?: React.ReactNode; wide?: boolean; side?: boolean; children: React.ReactNode; label?: string }) {
  return (
    <section className="team-home__card" data-wide={wide || undefined} data-side={side || undefined} aria-label={label ?? title}>
      <div className="team-home__card-head">
        <h2>
          {title} {count !== undefined && <span className="team-home__count">{count}</span>}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const addMonths = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

const assigneeText = (t: OpsTask) => (t.assignees.length ? `${t.assignees[0]!.name}${t.assignees.length > 1 ? ` 외 ${t.assignees.length - 1}명` : ""}` : "담당자 없음");

function MyTasks({ data, team, salesCount, onOpen, onToggle }: { data: TeamHomeData; team: HomeTeam; salesCount: number; onOpen: (t: OpsTask) => void; onToggle: (t: OpsTask, done: boolean) => void }) {
  return (
    <Card title="내 할 일" count={data.todo.length}>
      {team === "DH" && salesCount > 0 && (
        <Link className="team-home__note" to={APP_PATH.dhSales}>
          수주 관리에 오늘 연락할 기업 {salesCount}곳 →
        </Link>
      )}
      {!data.todo.length && <p className="team-home__muted">맡은 할 일이 없어요. 아래 타임라인이나 지난 기수 이맘때에서 가져올 수 있어요.</p>}
      <ul className="team-home__list">
        {data.todo.map((t) => {
          const due = dueLabel(t, data.today);
          return (
            <li key={t.id} className="team-home__task">
              <Checkbox checked={false} onCheckedChange={() => onToggle(t, true)} aria-label={`${t.title} 완료`} />
              <button type="button" className="team-home__task-body" onClick={() => onOpen(t)}>
                <span className="team-home__title">{t.title}</span>
                {t.assignees.length > 1 && <span className="team-home__muted">{t.assignees.map((a) => a.name).join(", ")}</span>}
              </button>
              <span className="team-home__due" data-tone={due.tone}>
                {t.status === "doing" ? "진행 중 · " : ""}
                {due.text}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Upcoming({ data, onOpen }: { data: TeamHomeData; onOpen: (t: OpsTask) => void }) {
  const days = groupByDay(data.upcoming, data.today);
  return (
    <Card title="앞으로 2주" side>
      {!days.length && <p className="team-home__muted">잡힌 일정이 없어요.</p>}
      {days.map(([day, tasks]) => (
        <div key={day} className="team-home__day">
          <DayChip day={day} today={data.today} />
          <ul className="team-home__day-list">
            {tasks.map((t) => (
              <li key={t.id}>
                <button type="button" className="team-home__event" onClick={() => onOpen(t)}>
                  <strong>{t.title}</strong>
                  <span className="team-home__muted">
                    {whenLabel(t)}
                    {t.kind === "meeting" && t.teams.includes("운영진") ? " · 운영진 회의" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function DayChip({ day, today }: { day: string; today: string }) {
  return (
    <div className="team-home__day-chip" data-today={day === today || undefined}>
      <span>{weekday(day)}</span>
      <strong>{Number(day.slice(8, 10))}</strong>
    </div>
  );
}

function Members({ data }: { data: TeamHomeData }) {
  return (
    <Card title="팀원" count={data.members.length}>
      <ul className="team-home__members">
        {data.members.map((m) => {
          const meta = [m.cohort ? `${m.cohort}기` : null, m.department].filter(Boolean).join(" · ");
          const body = (
            <>
              <RoundAvatar src={m.photo} size={36} name={m.name} />
              <span className="team-home__member-text">
                <strong>
                  {m.name}
                  {m.title && <span className="team-home__badge" data-soft={m.title === "에듀" || undefined}>{m.title}</span>}
                </strong>
                {meta && <span className="team-home__muted">{meta}</span>}
              </span>
            </>
          );
          return (
            <li key={m.id}>
              {m.profileId ? (
                <Link className="team-home__member" to={`/hr/people/${m.profileId}`}>
                  {body}
                </Link>
              ) : (
                <div className="team-home__member">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Meetings({ data, onOpen }: { data: TeamHomeData; onOpen: (t: OpsTask) => void }) {
  return (
    <Card title="회의록" side>
      {!data.meetings.length && <p className="team-home__muted">이번 기수 회의 기록이 없어요.</p>}
      <ul className="team-home__list">
        {data.meetings.map((t) => {
          const day = dayOf(t.startsAt!);
          const inner = (
            <>
              <span className="team-home__date">{shortDate(day)}</span>
              <span className="team-home__title team-home__ellipsis" title={t.title}>{t.title}</span>
              {t.notionUrl && <ExternalLinkIcon className="team-home__ext" aria-hidden />}
            </>
          );
          return (
            <li key={t.id}>
              {t.notionUrl ? (
                <a className="team-home__row team-home__row--link" href={t.notionUrl} target="_blank" rel="noreferrer">
                  {inner}
                </a>
              ) : (
                <button type="button" className="team-home__row team-home__row--link" onClick={() => onOpen(t)}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** 이번 기수 타임라인: 달마다 묶고, 지난 달은 접어 둔다. "내 것만"으로 좁힐 수 있다. */
function Timeline({ data, onOpen, onToggle }: { data: TeamHomeData; onOpen: (t: OpsTask) => void; onToggle: (t: OpsTask, done: boolean) => void }) {
  const [scope, setScope] = useState<"all" | "mine">("all");
  const [showPast, setShowPast] = useState(false);
  const thisMonth = data.today.slice(0, 7);
  const rows = scope === "mine" ? data.timeline.filter((t) => t.assignees.some((a) => a.id === data.me)) : data.timeline;
  const months = useMemo(() => {
    const map = new Map<string, OpsTask[]>();
    for (const t of rows) {
      const key = t.startsAt ? dayOf(t.startsAt).slice(0, 7) : "none";
      map.set(key, [...(map.get(key) ?? []), t]);
    }
    return [...map].sort(([a], [b]) => (a === "none" ? 1 : b === "none" ? -1 : a.localeCompare(b)));
  }, [rows]);
  // 기본으로는 지난 두 달부터 보인다(그보다 오래된 달은 접는다).
  const since = addMonths(thisMonth, -2);
  const past = months.filter(([m]) => m !== "none" && m < since);
  const shown = showPast ? months : months.filter(([m]) => m === "none" || m >= since);
  const done = rows.filter((t) => t.status === "done").length;
  return (
    <Card
      title={`${data.cohort ? `${data.cohort}기 ` : ""}타임라인`}
      count={rows.length}
      wide
      aside={
        <div className="team-home__tools">
          <span className="team-home__muted">완료 {done}</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={scope} onValueChange={(v) => v && setScope(v as typeof scope)} aria-label="보기">
            <ToggleGroupItem value="all">팀 전체</ToggleGroupItem>
            <ToggleGroupItem value="mine">내 것만</ToggleGroupItem>
          </ToggleGroup>
        </div>
      }
    >
      {past.length > 0 && (
        <button type="button" className="team-home__more" onClick={() => setShowPast(!showPast)}>
          {showPast ? "예전 달 접기" : `${Number(since.slice(5, 7))}월 전 ${past.reduce((n, [, ts]) => n + ts.length, 0)}건 더 보기`}
        </button>
      )}
      {!shown.length && <p className="team-home__muted">{scope === "mine" ? "이번 기수에 맡은 일이 없어요." : "이번 달부터 잡힌 일이 없어요."}</p>}
      {shown.map(([month, tasks]) => (
        <div key={month} className="team-home__month">
          <h3>
            {month === "none" ? "날짜 없음" : `${Number(month.slice(5, 7))}월`}
            {month === thisMonth && <span className="team-home__badge">이번 달</span>}
          </h3>
          <ul className="team-home__list">
            {tasks.map((t) => (
              <li key={t.id} className="team-home__task" data-done={t.status === "done" || undefined}>
                <Checkbox checked={t.status === "done"} onCheckedChange={(v) => onToggle(t, v === true)} aria-label={`${t.title} 완료`} />
                <button type="button" className="team-home__task-body" onClick={() => onOpen(t)}>
                  <span className="team-home__title">{t.title}</span>
                  <span className="team-home__muted">{[t.category, assigneeText(t)].filter(Boolean).join(" · ")}</span>
                </button>
                <span className="team-home__due">
                  {t.startsAt ? shortDate(dayOf(t.startsAt)) : ""}
                  {t.endsAt && dayOf(t.endsAt) !== dayOf(t.startsAt!) ? ` ~ ${shortDate(dayOf(t.endsAt))}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </Card>
  );
}

function Previous({ data, team, onCopy, reload }: { data: TeamHomeData; team: HomeTeam; onCopy: (c: NonNullable<TaskDraft["copy"]>) => void; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const tasks = data.previous.tasks;
  const copyAll = async () => {
    setBusy(true);
    try {
      for (const t of tasks) await teamHomeApi.create(team, { title: t.title, kind: t.kind, date: t.startsAt, time: null, endDate: null, assigneeIds: [] });
      toast.success(`${tasks.length}건을 내 할 일로 가져왔어요. 담당자는 각 할 일에서 바꿀 수 있어요.`);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "가져오지 못했어요.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card
      title={data.previous.cohort ? `지난 기수 이맘때 · ${data.previous.cohort}기` : "지난 기수 이맘때"}
      count={tasks.length}
      aside={tasks.length > 1 && <Button size="small" loading={busy} onClick={() => void copyAll()}>전부 가져오기</Button>}
    >
      {!tasks.length && <p className="team-home__muted">지난 기수의 이맘때 기록이 없어요.</p>}
      <ul className="team-home__list">
        {tasks.map((t) => (
          <li key={t.id} className="team-home__row">
            <span className="team-home__date">{shortDate(t.startsAt)}</span>
            <span className="team-home__title">{t.title}</span>
            <Button size="small" type="text" onClick={() => onCopy({ title: t.title, kind: t.kind, date: t.startsAt })}>
              가져오기
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Links({ data, team, reload }: { data: TeamHomeData; team: HomeTeam; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  const [form, setForm] = useState({ title: "", url: "" });
  const save = async () => {
    try {
      await teamHomeApi.addLink(team, { title: form.title.trim(), url: /^https?:\/\//.test(form.url.trim()) ? form.url.trim() : `https://${form.url.trim()}` });
      setForm({ title: "", url: "" });
      setAdding(false);
      await reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "더하지 못했어요.");
    }
  };
  // 팀 페이지·안내서처럼 지금 쓰는 것 먼저, 인수인계·아카이빙은 뒤로. 처음엔 6개만.
  const RANK: Record<string, number> = { "팀 페이지": 0, 안내서: 1, 계획서: 1, 규칙: 1, 템플릿: 2, 인수인계: 3, 아카이빙: 4 };
  const sorted = data.links.filter((l) => !l.common).sort((a, b) => (RANK[a.kind ?? ""] ?? 2) - (RANK[b.kind ?? ""] ?? 2));
  const teamLinks = all ? sorted : sorted.slice(0, 6);
  const common = data.links.filter((l) => l.common);
  const row = (l: TeamHomeData["links"][number], removable: boolean) => (
    <li key={l.id} className="team-home__link">
      <a className="team-home__row team-home__row--link" href={l.url} target="_blank" rel="noreferrer">
        <span className="team-home__title team-home__ellipsis" title={l.title}>{l.title}</span>
        {l.kind && <span className="team-home__muted">{l.kind}</span>}
      </a>
      {removable && (
        <button
          type="button"
          className="team-home__remove"
          aria-label={`${l.title} 지우기`}
          onClick={() => void teamHomeApi.removeLink(l.id).then(reload, (e: Error) => toast.error(e.message))}
        >
          <XIcon aria-hidden />
        </button>
      )}
    </li>
  );
  return (
    <Card title="자료" count={sorted.length} side aside={!adding && <Button size="small" type="text" icon={<PlusIcon size="1em" />} onClick={() => setAdding(true)}>링크</Button>}>
      {adding && (
        <form className="team-home__link-form" onSubmit={(e) => { e.preventDefault(); if (form.title.trim() && form.url.trim()) void save(); }}>
          <Input autoFocus placeholder="이름 (예: 인수인계서)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <Input placeholder="주소" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          <div className="team-home__link-actions">
            <Button size="small" onClick={() => setAdding(false)}>취소</Button>
            <Button size="small" type="primary" htmlType="submit" disabled={!form.title.trim() || !form.url.trim()}>더하기</Button>
          </div>
        </form>
      )}
      <ul className="team-home__list">{teamLinks.map((l) => row(l, true))}</ul>
      {(sorted.length > 6 || common.length > 0) && (
        <button type="button" className="team-home__more" onClick={() => setAll(!all)}>
          {all ? "접기" : `${Math.max(0, sorted.length - 6) + common.length}개 더 보기 (공통 자료 포함)`}
        </button>
      )}
      {all && common.length > 0 && (
        <>
          <h3 className="team-home__subhead">공통</h3>
          <ul className="team-home__list">{common.map((l) => row(l, false))}</ul>
        </>
      )}
    </Card>
  );
}
