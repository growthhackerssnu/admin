import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { APP_PATH, type AppKey } from "@dhbot/ui-shell";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { AppButton as Button } from "@/components/ui/app-button";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceError } from "@/components/ui/workspace-error";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { useNotifications } from "@/components/ui/use-notifications";
import { teamHomeApi, type HomeTeam, type OpsTask, type TeamHomeData } from "./api";
import { dueLabel, groupByDay, shortDate, weekday, whenLabel } from "./dates";
import { TaskDialog, type TaskDraft } from "./TaskDialog";
import "./team-home.css";

// 팀 홈(/dh/home·/hr/home·/pr/home). 내 할 일, 팀원(노션 팀 페이지 MEMBERS처럼), 앞으로 2주 일정, 작년 이맘때.
// 사람마다 자기가 담당자인 것만 보이고, 운영진 회의는 모두에게 보인다(백엔드 src/opsTasks).

const APP: Record<HomeTeam, AppKey> = { DH: "dhHome", HR: "hrHome", PR: "prHome" };
const EYEBROW: Record<HomeTeam, string> = { DH: "DH", HR: "HR · 에듀", PR: "PR" };

export default function TeamHome({ team }: { team: HomeTeam }) {
  const role = useAppRole();
  const counts = useNotifications();
  const [data, setData] = useState<TeamHomeData | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<TaskDraft | null>(null);
  const [showLastYear, setShowLastYear] = useState(false);

  const reload = useCallback(async () => {
    try {
      setData(await teamHomeApi.load(team));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "불러오지 못했어요.");
    }
  }, [team]);
  useEffect(() => void reload(), [reload]);

  const toggle = async (task: OpsTask) => {
    if (!data) return;
    const done = task.status !== "done";
    setData({ ...data, todo: data.todo.map((t) => (t.id === task.id ? { ...t, status: done ? "done" : "todo" } : t)) });
    try {
      await teamHomeApi.update(task.id, { status: done ? "done" : "todo" });
      if (done) toast.success(`완료: ${task.title}`, { action: { label: "되돌리기", onClick: () => void teamHomeApi.update(task.id, { status: "todo" }).then(reload) } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "저장하지 못했어요.");
      void reload();
    }
  };

  const today = data?.today;
  const salesCount = team === "DH" ? (counts.dhSales ?? 0) : 0;

  return (
    <AppShell role={role} current={APP[team]}>
      <main className="team-home">
        <PageHeader
          eyebrow={EYEBROW[team]}
          title="홈"
          subtitle={today ? `${Number(today.slice(5, 7))}월 ${Number(today.slice(8, 10))}일 ${weekday(today)}요일` : undefined}
          actions={
            <Button type="primary" icon={<PlusIcon size="1em" />} onClick={() => setDraft({})} disabled={!data}>
              할 일 추가
            </Button>
          }
        />
        {error && <WorkspaceError message={error} onRetry={reload} />}
        {!data && !error && <Skeleton className="h-64 w-full" />}
        {data && today && (
          <div className="team-home__columns">
            <div className="team-home__main">
              <section className="team-home__card" aria-label="내 할 일">
                <h2>
                  내 할 일 <span className="team-home__count">{data.todo.filter((t) => t.status !== "done").length}</span>
                </h2>
                {salesCount > 0 && (
                  <Link className="team-home__note" to={APP_PATH.dhSales}>
                    수주 관리에 오늘 연락할 기업 {salesCount}곳 →
                  </Link>
                )}
                {!data.todo.length && <p className="team-home__muted">맡은 할 일이 없어요.</p>}
                <ul className="team-home__list">
                  {data.todo.map((t) => {
                    const due = dueLabel(t, today);
                    const others = t.assignees.filter((a) => a.id !== null).length > 1 ? t.assignees.map((a) => a.name).join(", ") : null;
                    return (
                      <li key={t.id} className="team-home__task" data-done={t.status === "done" || undefined}>
                        <Checkbox checked={t.status === "done"} onCheckedChange={() => void toggle(t)} aria-label={`${t.title} 완료`} />
                        <button type="button" className="team-home__task-body" onClick={() => setDraft({ task: t })}>
                          <span className="team-home__title">{t.title}</span>
                          {others && <span className="team-home__muted">{others}</span>}
                        </button>
                        <span className="team-home__due" data-tone={t.status === "done" ? undefined : due.tone}>
                          {t.status === "doing" ? "진행 중 · " : ""}
                          {due.text}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section className="team-home__card" aria-label="팀원">
                <h2>
                  팀원 <span className="team-home__count">{data.members.length}</span>
                </h2>
                <ul className="team-home__members">
                  {data.members.map((m) => {
                    const meta = [m.cohort ? `${m.cohort}기` : null, m.department].filter(Boolean).join(" · ");
                    const body = (
                      <>
                        <RoundAvatar src={m.photo} size={32} name={m.name} />
                        <span className="team-home__member-text">
                          <strong>
                            {m.name}
                            {m.lead && <span className="team-home__badge">팀장</span>}
                            {team === "HR" && m.edu && <span className="team-home__badge team-home__badge--soft">에듀</span>}
                          </strong>
                          {meta && <span className="team-home__muted">{meta}</span>}
                        </span>
                      </>
                    );
                    return (
                      <li key={m.id}>
                        {m.profileId ? <Link className="team-home__member" to={`/hr/people/${m.profileId}`}>{body}</Link> : <div className="team-home__member">{body}</div>}
                      </li>
                    );
                  })}
                </ul>
              </section>

              {data.lastYear.length > 0 && (
                <section className="team-home__card team-home__card--quiet" aria-label="작년 이맘때">
                  <button type="button" className="team-home__disclosure" aria-expanded={showLastYear} onClick={() => setShowLastYear(!showLastYear)}>
                    <h2>작년 이맘때 한 일 <span className="team-home__count">{data.lastYear.length}</span></h2>
                    <span className="team-home__muted">{showLastYear ? "접기" : "보기"}</span>
                  </button>
                  {showLastYear && (
                    <ul className="team-home__list">
                      {data.lastYear.map((t) => (
                        <li key={t.id} className="team-home__row">
                          <span className="team-home__title">{t.title}</span>
                          <span className="team-home__muted">{t.startsAt ? shortDate(t.startsAt) : ""}</span>
                          <Button size="small" onClick={() => setDraft({ copy: { title: t.title, kind: t.kind, date: t.startsAt } })}>
                            올해 할 일로
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>

            <aside className="team-home__side">
              <section className="team-home__card" aria-label="앞으로 2주 일정">
                <h2>앞으로 2주</h2>
                {!data.upcoming.length && <p className="team-home__muted">잡힌 일정이 없어요.</p>}
                {groupByDay(data.upcoming, today).map(([day, tasks]) => (
                  <div key={day} className="team-home__day">
                    <div className="team-home__day-chip" data-today={day === today || undefined}>
                      <span>{weekday(day)}</span>
                      <strong>{Number(day.slice(8, 10))}</strong>
                    </div>
                    <ul className="team-home__day-list">
                      {tasks.map((t) => (
                        <li key={t.id}>
                          <button type="button" className="team-home__event" onClick={() => setDraft({ task: t })}>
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
              </section>
            </aside>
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
