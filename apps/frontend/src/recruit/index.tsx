import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { TrackTag } from "@/components/ui/track-tag";
import { WorkspaceStatus } from "@/components/ui/workspace-status";
import { Fragment, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "../quest/quest.css";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { PaperclipIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { AppShell, useAppRole } from "@/components/ui/app-shell";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { LoadingScreen } from "../lib/LoadingScreen";
import { useSession } from "../lib/useSession";
import {
  ApiClientError,
  getRecruitApplicant,
  getRecruitBoard,
  purgeRecruit,
  saveRecruitDecision,
  saveRecruitScore,
  saveRecruitSetting,
  syncRecruitMail,
  type RecruitApplicantDetail,
  type RecruitApplicantRow,
  type RecruitDecision,
  type RecruitBoard,
  type RecruitCriterion,
  type RecruitSetting,
  type RecruitSchedule,
  type RecruitStage,
  type RecruitTrack,
  type RecruitVerdict,
} from "../hr/lib/api";
import { AssignPane, MyQuestions } from "./GradeByQuestion";
import { reviewFiles as reviewFilesFlat, ReviewWorkspace, runFilesFor, type RecruitFile } from "./ReviewWorkspace";
import { InterviewBoard } from "./InterviewBoard";
import { AvailabilityPane } from "./Availability";
import { InterviewDocs, QuestData } from "./InterviewDocs";
import { DriveLinks } from "./DriveLinks";
import { CriteriaEditor, type CriterionDraft } from "./CriteriaEditor";
import { fmtPoint, groupCriteria, sumMax } from "./criteria";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { useConfirmation } from "@/components/ui/confirmation-dialog";
import { LiveNumber } from "@/components/ui/live-number";
import { refreshNotifications } from "@/components/ui/use-notifications";
import "./recruit.css";

// /hr/recruit — 지원자 검토. recruit@ghsnu.com으로 온 지원 메일을 서버가 지원자별로 묶어 둔다(apps/backend/src/hr/lib/recruit.ts).
// 탭: 지원자(메일·지원서·퀘스트 첨부) / 서류 채점 / 면접 채점 / 설정(기수·비중·평가 항목). 주소의 ?tab=·?a=(지원자)로 연다.
// 채점·설정은 관리자와 HR팀만, 나머지 학회원은 읽기만 한다.

type Tab = "applicants" | "document" | "interview" | "settings";
// 서류 채점 탭 안의 보기: 내 문제(배정된 문제를 지원자 전원에게) / 지원자별 / 배정(팀장)
type DocView = "mine" | "applicants" | "assign";
// 면접 채점 탭 안의 보기: 타임테이블(일시·면접관) / 지원자별 채점
type InterviewView = "timetable" | "availability" | "applicants";
const STAGE_OF: Partial<Record<Tab, RecruitStage>> = { document: "서류", interview: "면접" };

/** 면접 대본(퀘스트 읽기 창과 같은 서식). "지원자님"은 그대로 두고 맨 위에 지원자 이름만 보여 준다. */
function ScriptView({ markdown, name }: { markdown: string; name: string }) {
  return (
    <div className="quest-markdown script-view">
      <p className="recruit-sub">지원자: {name}</p>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
    </div>
  );
}

export const VERDICTS: RecruitVerdict[] = ["찬성", "보류", "반대"];
export const VERDICT_KEY: Record<RecruitVerdict, string> = { 찬성: "yes", 보류: "hold", 반대: "no" };

/** 지원자 전형에 맞는 항목: 공통 + 그 전형(백엔드 criteriaFor와 같다). */
const criteriaFor = (criteria: RecruitCriterion[], track: RecruitTrack | null) => criteria.filter((c) => !c.track || c.track === track);

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const fmtScore = (value: number | null) => (value === null ? "–" : value.toFixed(1));
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtSize = (bytes: number) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(bytes / 1024)}KB`);

export default function Recruit() {
  const role = useAppRole();
  const session = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [board, setBoard] = useState<RecruitBoard>();
  const [error, setError] = useState<string>();
  const [cohort, setCohort] = useState<number>();
  const [syncing, setSyncing] = useState(false);
  const token = session?.access_token;
  const tab = (params.get("tab") as Tab) || "applicants";
  const selected = params.get("a");
  const docView = (params.get("view") as DocView) || "mine";
  const interviewView = (params.get("iview") as InterviewView) || "timetable";
  // DA·DS는 따로 뽑으므로 따로 본다(전체/DA/DS). 모든 탭에 같이 걸린다.
  const trackFilter = params.get("track") as RecruitTrack | null;
  const { confirm, dialog } = useConfirmation();
  const [purging, setPurging] = useState(false);

  function load() {
    if (!token) return;
    getRecruitBoard(token, cohort)
      .then((b) => {
        setBoard(b);
        void refreshNotifications();
      })
      .catch((e) => setError(errorText(e, "지원자 목록을 불러오지 못했습니다.")));
  }
  useEffect(() => {
    if (session === null) navigate("/login", { replace: true });
    else load();
  }, [session, cohort]);

  const go = (next: { tab?: Tab; a?: string | null; view?: DocView; iview?: InterviewView; track?: RecruitTrack | "all" }) =>
    setParams(
      (p) => {
        if (next.track === "all") p.delete("track");
        else if (next.track) p.set("track", next.track);
        if (next.tab) p.set("tab", next.tab);
        if (next.view) p.set("view", next.view);
        if (next.iview) p.set("iview", next.iview);
        if (next.a === null) p.delete("a");
        else if (next.a) p.set("a", next.a);
        return p;
      },
      { replace: true },
    );

  async function sync() {
    if (!token) return;
    setSyncing(true);
    try {
      const result = await syncRecruitMail(token);
      if (result.skipped) toast.error(`가져오지 못했습니다: ${result.skipped}`);
      else toast.success(`새 지원 메일 ${result.added ?? 0}통을 가져왔습니다.`);
      load();
    } catch (e) {
      toast.error(errorText(e, "메일을 가져오지 못했습니다."));
    } finally {
      setSyncing(false);
    }
  }

  if (error)
    return (
      <AppShell role={role} current="recruit">
        <main className="recruit-page">
          <PageHeader eyebrow="HR" title="지원자 검토" />
          <p className="recruit-error">{error}</p>
        </main>
      </AppShell>
    );
  if (!board || !token) return <LoadingScreen />;
  const setting = board.setting;
  const allBoard = board;
  const count = (t: RecruitTrack) => allBoard.applicants.filter((a) => a.track === t).length;
  const view: RecruitBoard = trackFilter ? { ...board, applicants: board.applicants.filter((a) => a.track === trackFilter) } : board;

  async function purge() {
    if (!token) return;
    const ok = await confirm({
      title: `${setting.cohort}기 리크루팅 기록을 모두 삭제할까요?`,
      description: `지원자 ${allBoard.applicants.length}명의 지원 메일, 첨부 파일, 서류·면접 점수, 면접 일정, 최종 결정을 모두 지웁니다. 되돌릴 수 없습니다. 평가 항목·비중 설정은 남깁니다.`,
      okText: "모두 삭제",
      danger: true,
    });
    if (!ok) return;
    setPurging(true);
    try {
      const result = await purgeRecruit(setting.cohort, token);
      toast.success(`지원자 ${result.applicants}명, 파일 ${result.files}개를 삭제했습니다.`);
      go({ a: null });
      load();
    } catch (e) {
      toast.error(errorText(e, "삭제하지 못했습니다."));
    } finally {
      setPurging(false);
    }
  }

  return (
    <AppShell role={role} current="recruit">
      <main className="recruit-page">
        <PageHeader
          eyebrow="HR"
          title="지원자 검토"
          subtitle={
            <>
              {setting.cohort}기 모집 · 지원자 <LiveNumber value={allBoard.applicants.length} unit="명" /> (DA <LiveNumber value={count("DA")} /> · DS{" "}
              <LiveNumber value={count("DS")} />)
            </>
          }
          actions={
            <div className="recruit-actions">
              <SegmentedTabs indicator="recruit-track" className="recruit-track" label="전형">
                {(["all", "DA", "DS"] as const).map((t) => (
                  <button key={t} type="button" role="tab" aria-selected={(trackFilter ?? "all") === t} className="recruit-review__tab" onClick={() => go({ track: t, a: null })}>
                    {t === "all" ? "전체" : <>{t} <LiveNumber value={count(t)} /></>}
                  </button>
                ))}
              </SegmentedTabs>
              {board.cohorts.length > 1 && (
                <select
                  className="recruit-cohort"
                  value={setting.cohort}
                  onChange={(event) => setCohort(Number(event.target.value))}
                  aria-label="기수"
                >
                  {board.cohorts.map((c) => (
                    <option key={c} value={c}>
                      {c}기
                    </option>
                  ))}
                </select>
              )}
              {board.canEdit && (
                <Button onClick={sync} disabled={syncing}>
                  <RefreshCwIcon className="size-4" aria-hidden /> 메일 가져오기
                </Button>
              )}
            </div>
          }
        />
        <Tabs value={tab} onValueChange={(next) => go({ tab: next as Tab })}>
          <TabsList>
            <TabsTrigger value="applicants">지원자</TabsTrigger>
            <TabsTrigger value="document">
              서류 채점{board.todo.document > 0 && <span className="ds-count-badge" title="내게 배정된 문제를 아직 다 안 매긴 지원자">{board.todo.document}</span>}
            </TabsTrigger>
            <TabsTrigger value="interview">
              면접 채점{board.todo.interviewToday > 0 && <span className="ds-count-badge" title="오늘 내 면접인데 아직 점수를 안 낸 지원자">{board.todo.interviewToday}</span>}
            </TabsTrigger>
            <TabsTrigger value="settings">설정</TabsTrigger>
          </TabsList>
          {(["applicants", "document", "interview"] as const).map((t) => (
              <TabsContent key={t} value={t}>
                {t === "document" && (
                  <SegmentedTabs indicator="recruit-doc-view" className="recruit-views" label="서류 채점 보기">
                    {(
                      [
                        ["mine", board.todo.document > 0 ? `내 문제 · ${board.todo.document}` : "내 문제"],
                        ["applicants", "지원자별"],
                        ...(board.canEditSettings ? [["assign", "문제별 배정"]] : []),
                      ] as [DocView, string][]
                    ).map(([v, label]) => (
                      <button key={v} type="button" role="tab" aria-selected={docView === v} className="recruit-review__tab" onClick={() => go({ view: v })}>
                        {label}
                      </button>
                    ))}
                  </SegmentedTabs>
                )}
                {t === "interview" && (
                  <SegmentedTabs indicator="recruit-interview-view" className="recruit-views" label="면접 보기">
                    {(
                      [
                        ["timetable", "일정"],
                        ["availability", "가능 시간"],
                        ["applicants", "지원자별 채점"],
                      ] as [InterviewView, string][]
                    ).map(([v, label]) => (
                      <button key={v} type="button" role="tab" aria-selected={interviewView === v} className="recruit-review__tab" onClick={() => go({ iview: v })}>
                        {label}
                      </button>
                    ))}
                  </SegmentedTabs>
                )}
                {t === "interview" && interviewView === "timetable" ? (
                  <InterviewBoard board={view} token={token} onSaved={load} />
                ) : t === "interview" && interviewView === "availability" ? (
                  <AvailabilityPane board={view} token={token} onSaved={load} />
                ) : t === "document" && docView === "mine" ? (
                  <MyQuestions board={view} token={token} onSaved={load} />
                ) : t === "document" && docView === "assign" && board.canEditSettings ? (
                  <AssignPane board={view} token={token} onSaved={load} />
                ) : t === "applicants" ? (
                  <Overview board={view} token={token} selected={selected} onSelect={(a) => go({ a })} onSaved={load} />
                ) : (
                <ApplicantsPane
                  tab={t}
                  token={token}
                  board={view}
                  setting={setting}
                  selected={selected}
                  onSelect={(a) => go({ a })}
                  onSaved={load}
                />
                )}
              </TabsContent>
            ))}
          <TabsContent value="settings">
            <SettingsPane
              token={token}
              setting={setting}
              canEdit={board.canEditSettings}
              onSaved={load}
            />
            <InterviewDocs key={setting.interviewScript.length} board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
            <QuestData board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
            <DriveLinks board={board} token={token} canEdit={board.canEditSettings} onSaved={load} />
            {board.canPurge && (
              <section className="recruit-danger">
                <h3>리크루팅 기록 삭제</h3>
                <p className="recruit-sub">그 기수의 지원자·메일·파일·점수·면접 일정·결정을 모두 지웁니다.</p>
                <Button danger onClick={purge} disabled={purging || !board.applicants.length}>
                  <Trash2Icon className="size-4" aria-hidden /> {purging ? "삭제 중…" : `${setting.cohort}기 기록 모두 삭제`}
                </Button>
              </section>
            )}
          </TabsContent>
        </Tabs>
        {dialog}
      </main>
    </AppShell>
  );
}

// ---------- 지원자 탭: 한눈에 보기 ----------

const DECISIONS: RecruitDecision[] = ["서류 불합격", "면접 불합격", "최종 합격"];
const ROLE_LABEL = { lead: "Lead", da: "DA", ds: "DS", staff: "Staff" } as const;

type SortKey = "final" | "yes" | "document" | "interview" | "received";
const SORTS: Record<SortKey, (a: RecruitApplicantRow, b: RecruitApplicantRow) => number> = {
  final: (a, b) => (b.final ?? -1) - (a.final ?? -1),
  // 찬성 많은 순, 같으면 반대 적은 순, 그다음 최종 점수
  yes: (a, b) =>
    verdictCount(b, "찬성") - verdictCount(a, "찬성") || verdictCount(a, "반대") - verdictCount(b, "반대") || (b.final ?? -1) - (a.final ?? -1),
  document: (a, b) => (b.document.average ?? -1) - (a.document.average ?? -1),
  interview: (a, b) => (b.interview.average ?? -1) - (a.interview.average ?? -1),
  received: (a, b) => a.lastMailAt.localeCompare(b.lastMailAt),
};
function verdictCount(r: RecruitApplicantRow, v: RecruitVerdict) {
  return r.verdicts.filter((x) => x.verdict === v).length;
}

/** 면접관 의견: 면접관 사진, 테두리 색이 의견(찬성 초록·보류 노랑·반대 빨강, 아직이면 회색 점선). */
export function VerdictFaces({ row, people }: { row: RecruitApplicantRow; people: Map<string, { displayName: string; photo: string | null }> }) {
  const list = row.verdicts.length ? row.verdicts : Array.from({ length: 4 }, () => ({ role: null, graderId: null, verdict: null }));
  return (
    <span className="vf">
      {list.map((v, i) => {
        const p = v.graderId ? people.get(v.graderId) : undefined;
        return (
          <span
            key={i}
            className={`vf__one${v.verdict ? ` verdict--${VERDICT_KEY[v.verdict]} is-done` : ""}${v.graderId ? "" : " is-empty"}`}
            title={`${v.role ? `${ROLE_LABEL[v.role]} ` : ""}${p?.displayName ?? "미배정"}: ${v.verdict ?? "아직"}`}
          >
            {p ? <RoundAvatar src={p.photo} name={p.displayName} size={24} /> : <span className="vf__blank" />}
          </span>
        );
      })}
    </span>
  );
}

function Overview({
  board,
  token,
  selected,
  onSelect,
  onSaved,
}: {
  board: RecruitBoard;
  token: string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onSaved: () => void;
}) {
  const people = new Map([...board.interviewers, ...board.graders].map((m) => [m.id, m]));
  const [sort, setSort] = useState<SortKey>("final");
  const rows = [...board.applicants].sort((a, b) => SORTS[sort](a, b) || a.lastMailAt.localeCompare(b.lastMailAt));
  // DA·DS는 따로 뽑으므로 따로 정렬하고 순위도 따로 매긴다(전형을 모르는 지원자는 맨 아래)
  const sections = (["DA", "DS", null] as const)
    .map((t) => ({ track: t, rows: rows.filter((r) => r.track === t) }))
    .filter((sec) => sec.rows.length);
  const open = board.applicants.find((a) => a.id === selected);
  const { documentWeight: dw, interviewWeight: iw } = board.setting;

  async function decide(row: RecruitApplicantRow, decision: RecruitDecision | null) {
    try {
      await saveRecruitDecision(row.id, decision, token);
      toast.success(`${row.name}: ${decision ?? "결정 지움"}`);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "최종 의견을 저장하지 못했습니다."));
    }
  }
  const head = (key: SortKey, label: string, title?: string) => (
    <th title={title}>
      <button type="button" className={`ov-sort${sort === key ? " is-on" : ""}`} onClick={() => setSort(key)}>
        {label}
        {sort === key && " ↓"}
      </button>
    </th>
  );

  if (!rows.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>아직 들어온 지원 메일이 없어요. recruit@ghsnu.com 메일은 10분마다 들어와요.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return (
    <>
      <div className="overview__scroll">
        <table className="recruit-list overview">
          <thead>
            <tr>
              <th className="overview__rank">#</th>
              <th>이름</th>
              <th>이메일</th>
              {head("received", "받은 때")}
              {head("document", "서류")}
              {head("interview", "면접(보정)", "면접관마다 후한 정도를 맞춘 점수(같은 지원자를 본 다른 면접관과 비교)")}
              {head("final", "최종 점수", `서류 ${dw}% + 면접(보정) ${iw}%`)}
              {head("yes", "면접관 의견", "찬성 많은 순으로 정렬")}
              <th>최종 의견</th>
            </tr>
          </thead>
          {sections.map((sec) => (
          <tbody key={sec.track ?? "none"}>
            {sections.length > 1 && (
              <tr className="overview__section">
                <td colSpan={9}>
                  {sec.track ?? "전형 모름"} <span className="recruit-sub"><LiveNumber value={sec.rows.length} unit="명" /></span>
                </td>
              </tr>
            )}
            {sec.rows.map((row, index) => (
              <tr key={row.id} className={row.id === selected ? "is-selected" : undefined} onClick={() => onSelect(row.id)}>
                <td className="overview__rank recruit-sub">{index + 1}</td>
                <td>
                  <div className="recruit-name">
                    {row.name}
                    <TrackTag className="ml-2">{row.track ?? "전형?"}</TrackTag>
                    {sort === "final" && board.setting.scorePassCount !== null && row.final !== null && index < board.setting.scorePassCount && (
                      <WorkspaceStatus tone="success" className="ml-2">점수 합격</WorkspaceStatus>
                    )}
                  </div>
                </td>
                <td className="recruit-sub">{row.email}</td>
                <td className="recruit-sub">{fmtDate(row.lastMailAt)}</td>
                <td>{row.document.average === null ? <span className="recruit-sub"><LiveNumber value={row.document.done} />/{row.document.total}항목</span> : <LiveNumber>{fmtScore(row.document.average)}</LiveNumber>}</td>
                <td title={row.interview.raw === null ? undefined : `원점수 ${fmtScore(row.interview.raw)}`}>{row.interview.average === null ? "–" : <LiveNumber>{fmtScore(row.interview.average)}</LiveNumber>}</td>
                <td className="overview__final">{row.final === null ? "–" : <LiveNumber>{fmtScore(row.final)}</LiveNumber>}</td>
                <td>
                  <VerdictFaces row={row} people={people} />
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  {board.canEditSettings ? (
                    <select
                      className={`recruit-cohort overview__decision${row.decision ? ` decision--${DECISIONS.indexOf(row.decision)}` : ""}`}
                      value={row.decision ?? ""}
                      onChange={(e) => void decide(row, (e.target.value || null) as RecruitDecision | null)}
                      aria-label={`${row.name} 최종 의견`}
                    >
                      <option value="">–</option>
                      {DECISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={row.decision ? `decision--${DECISIONS.indexOf(row.decision)}` : "recruit-sub"}>{row.decision ?? "–"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          ))}
        </table>
      </div>
      <Sheet open={!!open} onOpenChange={(next) => !next && onSelect(null)}>
        <SheetContent side="right" className="overview-sheet" aria-describedby={undefined}>
          {open && <ScoreSheet key={open.id} row={open} board={board} token={token} people={people} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

/** 지원자 한 명의 점수 한눈에: 서류 문항별 채점자 점수, 면접 문항별 면접관 4명 점수·의견·코멘트, 파일. 채점은 서류·면접 탭에서. */
function ScoreSheet({
  row,
  board,
  token,
  people,
}: {
  row: RecruitApplicantRow;
  board: RecruitBoard;
  token: string;
  people: Map<string, { displayName: string; photo: string | null }>;
}) {
  const [detail, setDetail] = useState<RecruitApplicantDetail>();
  const [viewing, setViewing] = useState<RecruitFile | null>();
  useEffect(() => {
    getRecruitApplicant(row.id, token)
      .then(setDetail)
      .catch((e) => toast.error(errorText(e, "지원자를 불러오지 못했습니다.")));
  }, [row.id, token]);
  const setting = board.setting;
  const doc = criteriaFor(setting.documentCriteria, row.track);
  const iv = criteriaFor(setting.interviewCriteria, row.track);
  const docRows = detail?.scores.filter((s) => s.stage === "서류") ?? [];
  const ivRows = detail?.scores.filter((s) => s.stage === "면접") ?? [];
  // 면접관 열 순서: 배정된 Lead·DA·DS·Staff, 그 밖에 점수를 낸 사람
  const panel = row.verdicts.filter((v) => v.graderId).map((v) => ({ id: v.graderId!, role: v.role }));
  const ivCols = [...panel, ...ivRows.filter((s) => !panel.some((p) => p.id === s.graderId)).map((s) => ({ id: s.graderId, role: null }))];
  const docCols = docRows.map((s) => s.graderId);
  const files = detail?.mails.flatMap((m) => m.attachments) ?? [];
  const avg = (vals: (number | undefined)[]) => {
    const n = vals.filter((v): v is number => typeof v === "number");
    return n.length ? n.reduce((a, b) => a + b, 0) / n.length : undefined;
  };
  const face = (id: string, sub?: string) => (
    <span className="ss__face">
      <RoundAvatar src={people.get(id)?.photo} name={people.get(id)?.displayName ?? "?"} size={22} />
      <span>{people.get(id)?.displayName ?? detail?.scores.find((s) => s.graderId === id)?.graderName ?? "?"}</span>
      {sub && <small>{sub}</small>}
    </span>
  );

  const table = (criteria: RecruitCriterion[], cols: { id: string; role?: string | null }[], rowsOf: typeof docRows, extra?: React.ReactNode) => (
    <div className="ss__scroll">
      <table className="ss__table">
        <thead>
          <tr>
            <th className="ss__item">문항</th>
            {cols.map((c) => (
              <th key={c.id}>{face(c.id, c.role ? ROLE_LABEL[c.role as keyof typeof ROLE_LABEL] : undefined)}</th>
            ))}
            <th>평균</th>
            <th>만점</th>
          </tr>
        </thead>
        <tbody>
          {groupCriteria(criteria).map((cat) => (
            <Fragment key={cat.category || "_"}>
              {cat.category && (
                <tr className="ss__cat">
                  <td colSpan={cols.length + 3}>{cat.category}</td>
                </tr>
              )}
              {cat.groups.flatMap((g) =>
                g.items.map((c, i) => {
                  const vals = cols.map((col) => rowsOf.find((s) => s.graderId === col.id)?.scores[c.id]);
                  const a = avg(vals);
                  return (
                    <tr key={c.id}>
                      <td className="ss__item">
                        {i === 0 && g.group && <span className="ss__grp">{g.group}</span>}
                        {c.name}
                      </td>
                      {vals.map((v, j) => (
                        <td key={j} className={v === undefined ? "ss__none" : undefined}>
                          {v === undefined ? "–" : fmtPoint(v)}
                        </td>
                      ))}
                      <td className="ss__avg">{a === undefined ? "–" : fmtPoint(Math.round(a * 100) / 100)}</td>
                      <td className="recruit-sub">{fmtPoint(c.max)}</td>
                    </tr>
                  );
                }),
              )}
            </Fragment>
          ))}
          <tr className="ss__total">
            <td>합계</td>
            {cols.map((col) => {
              const s = rowsOf.find((x) => x.graderId === col.id);
              return <td key={col.id}>{s ? fmtPoint(criteria.reduce((t, c) => t + (s.scores[c.id] ?? 0), 0)) : "–"}</td>;
            })}
            <td className="ss__avg">{fmtPoint(Math.round(criteria.reduce((t, c) => t + (avg(cols.map((col) => rowsOf.find((s) => s.graderId === col.id)?.scores[c.id])) ?? 0), 0) * 100) / 100)}</td>
            <td className="recruit-sub">{fmtPoint(sumMax(criteria))}</td>
          </tr>
          {extra}
        </tbody>
      </table>
    </div>
  );

  // 서류는 문제마다 채점자가 달라(문제별 배정) 열 대신 한 칸에 "사진 점수"를 모은다
  const docTable = () => (
    <div className="ss__scroll">
      <table className="ss__table">
        <thead>
          <tr>
            <th className="ss__item">문항</th>
            <th className="ss__who">채점</th>
            <th title="AI 가채점(참고, 점수에 안 들어감)">AI</th>
            <th>평균</th>
            <th>만점</th>
          </tr>
        </thead>
        <tbody>
          {groupCriteria(doc).map((cat) => (
            <Fragment key={cat.category || "_"}>
              {cat.category && (
                <tr className="ss__cat">
                  <td colSpan={5}>{cat.category}</td>
                </tr>
              )}
              {cat.groups.flatMap((g) =>
                g.items.map((c, i) => {
                  const given = docRows.filter((r) => typeof r.scores[c.id] === "number");
                  const a = avg(given.map((r) => r.scores[c.id]));
                  return (
                    <tr key={c.id}>
                      <td className="ss__item">
                        {i === 0 && g.group && <span className="ss__grp">{g.group}</span>}
                        {c.name}
                      </td>
                      <td className="ss__who">
                        {given.length ? (
                          given.map((r) => (
                            <span key={r.graderId} className="ss__given" title={r.graderName}>
                              <RoundAvatar src={people.get(r.graderId)?.photo} name={r.graderName} size={20} />
                              {fmtPoint(r.scores[c.id]!)}
                            </span>
                          ))
                        ) : (
                          <span className="ss__none">아직</span>
                        )}
                      </td>
                      <td className="recruit-sub" title={row.ai?.items[c.id]?.reason}>
                        {row.ai?.status === "done" && row.ai.items[c.id] ? fmtPoint(row.ai.items[c.id]!.score) : "–"}
                      </td>
                      <td className="ss__avg">{a === undefined ? "–" : fmtPoint(Math.round(a * 100) / 100)}</td>
                      <td className="recruit-sub">{fmtPoint(c.max)}</td>
                    </tr>
                  );
                }),
              )}
            </Fragment>
          ))}
          <tr className="ss__total">
            <td>합계</td>
            <td />
            <td className="recruit-sub">
              {row.ai?.status === "done" ? fmtPoint(doc.reduce((t, c) => t + (row.ai!.items[c.id]?.score ?? 0), 0)) : "–"}
            </td>
            <td className="ss__avg">
              {fmtPoint(Math.round(doc.reduce((t, c) => t + (avg(docRows.map((r) => r.scores[c.id])) ?? 0), 0) * 100) / 100)}
            </td>
            <td className="recruit-sub">{fmtPoint(sumMax(doc))}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <SheetHeader className="ss__head">
        <SheetTitle>
          {row.name} <TrackTag className="ml-2">{row.track ?? "?"}</TrackTag>
        </SheetTitle>
        <div className="ss__summary">
          <span>
            서류 <strong><LiveNumber>{fmtScore(row.document.average)}</LiveNumber></strong>
          </span>
          <span>
            면접(보정) <strong><LiveNumber>{fmtScore(row.interview.average)}</LiveNumber></strong>
            {row.interview.raw !== null && <small> 원점수 {fmtScore(row.interview.raw)}</small>}
          </span>
          <span>
            최종 <strong><LiveNumber>{fmtScore(row.final)}</LiveNumber></strong>
          </span>
          <VerdictFaces row={row} people={people} />
          {row.decision && <span className={`decision--${DECISIONS.indexOf(row.decision)}`}>{row.decision}</span>}
        </div>
        <span className="recruit-sub">
          {row.email} · {fmtDate(row.lastMailAt)} 받음
        </span>
      </SheetHeader>
      <div className="ss">
        {!detail ? (
          <Spinner />
        ) : (
          <>
            <h3>서류</h3>
            {docCols.length ? docTable() : <p className="recruit-sub">아직 서류 점수가 없어요.</p>}
            <h3>면접</h3>
            {ivCols.length
              ? table(
                  iv,
                  ivCols,
                  ivRows,
                  <>
                    <tr>
                      <td>최종 의견</td>
                      {ivCols.map((c) => {
                        const v = ivRows.find((s) => s.graderId === c.id)?.verdict;
                        return (
                          <td key={c.id}>
                            {v ? (
                              <span className={`verdict-tag verdict--${VERDICT_KEY[v]}`}>
                                <span className="verdict-dot" aria-hidden />
                                {v}
                              </span>
                            ) : (
                              "–"
                            )}
                          </td>
                        );
                      })}
                      <td colSpan={2} />
                    </tr>
                    <tr className="ss__comments">
                      <td>코멘트</td>
                      {ivCols.map((c) => (
                        <td key={c.id}>{ivRows.find((s) => s.graderId === c.id)?.comment || "–"}</td>
                      ))}
                      <td colSpan={2} />
                    </tr>
                  </>,
                )
              : <p className="recruit-sub">아직 면접 점수가 없어요.</p>}
            <h3>파일</h3>
            <ul className="recruit-files">
              {reviewFilesFlat(files).map((f) => (
                <li key={`${f.from ?? ""}/${f.name}`}>
                  <PaperclipIcon className="size-3.5" aria-hidden />
                  <button type="button" className="recruit-files__open" onClick={() => setViewing(f)} disabled={!f.url}>
                    {f.name}
                  </button>
                  <span className="recruit-sub">{fmtSize(f.size)}</span>
                </li>
              ))}
            </ul>
            <Sheet open={viewing !== undefined} onOpenChange={(next) => !next && setViewing(undefined)}>
              <SheetContent side="right" className="recruit-review-sheet" aria-describedby={undefined}>
                <SheetHeader className="recruit-review-sheet__head">
                  <SheetTitle>{row.name}</SheetTitle>
                </SheetHeader>
                {viewing !== undefined && (
                  <ReviewWorkspace
                    files={files}
                    initial={viewing ?? undefined}
                    runFiles={runFilesFor(board.questData, row.track)}
                    side={<p className="recruit-sub">채점은 서류 채점·면접 채점 탭에서 합니다.</p>}
                  />
                )}
              </SheetContent>
            </Sheet>
          </>
        )}
      </div>
    </>
  );
}

// ---------- 지원자 목록 + 상세 (지원자·서류·면접 탭이 같이 쓴다) ----------

function ApplicantsPane({
  tab,
  token,
  board,
  setting,
  selected,
  onSelect,
  onSaved,
}: {
  tab: "applicants" | "document" | "interview";
  token: string;
  board: RecruitBoard;
  setting: RecruitSetting;
  selected: string | null;
  onSelect: (id: string) => void;
  onSaved: () => void;
}) {
  const stage = STAGE_OF[tab];
  // 채점 탭은 점수 높은 순(아직 점수 없는 사람은 아래), 지원자 탭은 받은 순.
  const rows = useMemo(() => {
    if (!stage) return board.applicants;
    const key = (row: RecruitApplicantRow) => (stage === "서류" ? row.document.average : (row.final ?? row.interview.average));
    return [...board.applicants].sort((a, b) => (key(b) ?? -1) - (key(a) ?? -1));
  }, [board.applicants, stage]);
  // 설정한 인원까지 표시: 서류 탭은 서류 점수 상위 '면접 인원', 면접 탭은 최종 점수 상위 '점수 합격 인원'.
  // 인원은 전형별: 같은 전형 안에서 몇 번째인지로 자른다
  const rankInTrack = (row: RecruitApplicantRow) => rows.filter((r) => r.track === row.track).indexOf(row);
  const cutoff = (row: RecruitApplicantRow, _index: number) => {
    const index = rankInTrack(row);
    if (stage === "서류" && setting.interviewCount !== null && row.document.average !== null && index < setting.interviewCount) return "면접";
    if (stage === "면접" && setting.scorePassCount !== null && row.final !== null && index < setting.scorePassCount) return "점수 합격";
    return null;
  };

  if (!rows.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>아직 들어온 지원 메일이 없어요. recruit@ghsnu.com 메일은 10분마다 들어와요.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  return (
    <>
      {stage && (
        <p className="recruit-sub recruit-counts">
          {stage === "서류"
            ? `전형별 면접 ${setting.interviewCount ?? "–"}명 · 서류 ${setting.documentWeight}% 반영`
            : `전형별 총 선발 ${setting.totalSelect ?? "–"}명 중 점수 합격 ${setting.scorePassCount ?? "–"}명${
                setting.totalSelect !== null && setting.scorePassCount !== null ? ` · 논의 ${setting.totalSelect - setting.scorePassCount}명` : ""
              } · 서류 ${setting.documentWeight}% + 면접 ${setting.interviewWeight}%`}
        </p>
      )}
    <div className="recruit-layout">
      <table className="recruit-list">
        <thead>
          <tr>
            <th>이름</th>
            {stage === "서류" && <th>서류</th>}
            {stage === "면접" && (
              <>
                <th>서류</th>
                <th>면접</th>
                <th>최종</th>
              </>
            )}
            {!stage && <th>받은 때</th>}
            <th>{stage ? "내 채점" : "파일"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id} className={row.id === selected ? "is-selected" : undefined} onClick={() => onSelect(row.id)}>
              <td>
                <div className="recruit-name">
                  {stage && <span className="recruit-rank">{rankInTrack(row) + 1}</span>}
                  {row.name}
                  <TrackTag className="ml-2">{row.track ?? "전형?"}</TrackTag>
                  {cutoff(row, index) && <WorkspaceStatus tone="success" className="ml-2">{cutoff(row, index)}</WorkspaceStatus>}
                </div>
                <div className="recruit-sub">{row.email}</div>
              </td>
              {stage === "서류" && (
                <td>
                  {row.document.average === null ? (
                    <span className="recruit-sub">{row.document.done}/{row.document.total}항목</span>
                  ) : (
                    fmtScore(row.document.average)
                  )}
                  <span className="recruit-sub"> ({row.document.graders}명)</span>
                </td>
              )}
              {stage === "면접" && (
                <>
                  <td>{fmtScore(row.document.average)}</td>
                  <td>{fmtScore(row.interview.average)}<span className="recruit-sub"> ({row.interview.graders})</span></td>
                  <td className="recruit-final">{fmtScore(row.final)}</td>
                </>
              )}
              {!stage && <td className="recruit-sub">{fmtDate(row.lastMailAt)}</td>}
              <td className="recruit-sub">{stage ? (row.myStages.includes(stage) ? "완료" : "–") : `${row.fileCount}개`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="recruit-detail">
        {selected ? (
          <ApplicantDetail
            key={`${selected}-${tab}`}
            id={selected}
            token={token}
            stage={stage}
            setting={setting}
            canEdit={board.canEdit}
            me={board.me}
            lead={board.canEditSettings}
            schedule={board.applicants.find((r) => r.id === selected)?.schedule ?? null}
            materials={board.materials}
            questData={board.questData}
            onSaved={onSaved}
          />
        ) : (
          <p className="recruit-sub">왼쪽에서 지원자를 고르세요.</p>
        )}
      </section>
    </div>
    </>
  );
}

function ApplicantDetail({
  id,
  token,
  stage,
  setting,
  canEdit,
  me,
  lead,
  schedule,
  materials,
  questData,
  onSaved,
}: {
  id: string;
  token: string;
  stage?: RecruitStage;
  setting: RecruitSetting;
  canEdit: boolean;
  me: string;
  /** HR 팀장·관리자: 배정과 상관없이 모든 항목을 매길 수 있다 */
  lead: boolean;
  /** 면접 일정·면접관. 면접관이 정해졌으면 그 넷과 팀장만 면접 점수를 매긴다 */
  schedule: RecruitSchedule | null;
  /** 면접 자료(면접문제 PDF 등) — 면접 채점 때 파일 탭에 같이 */
  materials: RecruitBoard["materials"];
  questData: RecruitBoard["questData"];
  onSaved: () => void;
}) {
  const [detail, setDetail] = useState<RecruitApplicantDetail>();
  const [error, setError] = useState<string>();
  // 채점 작업 화면: 열린 파일(undefined면 닫힘, null이면 첫 파일부터)
  const [viewing, setViewing] = useState<RecruitFile | null>();
  const [scoreStage, setScoreStage] = useState<RecruitStage>(stage ?? "서류");
  useEffect(() => {
    getRecruitApplicant(id, token)
      .then(setDetail)
      .catch((e) => setError(errorText(e, "지원자를 불러오지 못했습니다.")));
  }, [id, token]);

  if (error) return <p className="recruit-error">{error}</p>;
  if (!detail) return <Spinner />;
  const files = detail.mails.flatMap((mail) => mail.attachments);
  const panel = schedule ? [schedule.leadId, schedule.daId, schedule.dsId, schedule.staffId].filter(Boolean) : [];
  const interviewAllowed = lead || !panel.length || panel.includes(me);
  const scoreForm = (which: RecruitStage, compact = false) => (
    <ScoreForm
      key={which}
      detail={detail}
      stage={which}
      criteria={criteriaFor(which === "서류" ? setting.documentCriteria : setting.interviewCriteria, detail.track)}
      canEdit={canEdit && (which !== "면접" || interviewAllowed)}
      // 서류는 배정된 문제만 매긴다(배정 없는 문제는 누구나, 팀장은 전부)
      locked={
        which === "서류" && !lead
          ? new Set(Object.entries(setting.documentAssignments).filter(([, ids]) => ids.length && !ids.includes(me)).map(([cid]) => cid))
          : undefined
      }
      token={token}
      compact={compact}
      onSaved={(next) => {
        setDetail(next);
        onSaved();
      }}
    />
  );

  return (
    <div className="recruit-detail__body">
      <header>
        <h2>
          {detail.name} <TrackTag className="ml-2">{detail.track ?? "전형 모름"}</TrackTag>
        </h2>
        <a className="recruit-sub" href={`mailto:${detail.email}`}>{detail.email}</a>
        {files.length > 0 && (
          <Button type="primary" className="recruit-open-review" onClick={() => setViewing(null)}>
            {canEdit ? "열어서 채점" : "파일 열어 보기"}
          </Button>
        )}
      </header>
      {stage ? (
        <>
          <FileList files={files} onOpen={setViewing} />
          {scoreForm(stage)}
        </>
      ) : (
        detail.mails.map((mail) => (
          <article key={mail.messageId} className="recruit-mail">
            <div className="recruit-mail__head">
              <strong>{mail.subject || "(제목 없음)"}</strong>
              <span className="recruit-sub">{fmtDate(mail.receivedAt)}</span>
            </div>
            <FileList files={mail.attachments} onOpen={setViewing} />
            {mail.body && <pre className="recruit-mail__body">{mail.body}</pre>}
          </article>
        ))
      )}
      <Sheet open={viewing !== undefined} onOpenChange={(open) => !open && setViewing(undefined)}>
        <SheetContent side="right" className="recruit-review-sheet" aria-describedby={undefined}>
          <SheetHeader className="recruit-review-sheet__head">
            <SheetTitle>
              {detail.name} <TrackTag className="ml-2">{detail.track ?? "전형 모름"}</TrackTag>
            </SheetTitle>
          </SheetHeader>
          {viewing !== undefined && (
            <ReviewWorkspace
              files={scoreStage === "면접" ? [...materials.map((m) => ({ ...m, from: "면접 자료" })), ...files] : files}
              extra={
                setting.interviewScript.trim()
                  ? [{ key: "script", label: "면접 대본", node: <ScriptView markdown={setting.interviewScript} name={detail.name} /> }]
                  : []
              }
              initialExtra={stage === "면접" ? "script" : undefined}
              runFiles={runFilesFor(questData, detail.track)}
              initial={viewing ?? undefined}
              side={
                <>
                  <SegmentedTabs indicator="recruit-score-stage" className="recruit-review__stages">
                    {(["서류", "면접"] as const).map((s) => (
                      <button key={s} type="button" role="tab" aria-selected={scoreStage === s} className="recruit-review__tab" onClick={() => setScoreStage(s)}>
                        {s}
                      </button>
                    ))}
                  </SegmentedTabs>
                  {scoreForm(scoreStage, true)}
                </>
              }
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

// zip은 서버가 풀어 둔다(from = zip 이름). zip 밑에 푼 파일을 들여 쓰고, 누르면 채점 작업 화면에서 연다.
function FileList({ files, onOpen }: { files: RecruitFile[]; onOpen: (file: RecruitFile) => void }) {
  if (!files.length) return <p className="recruit-sub">첨부 파일 없음</p>;
  const top = files.filter((f) => !f.from);
  const inside = (zip: RecruitFile) => files.filter((f) => f.from === zip.name);
  const unpacked = (file: RecruitFile) => inside(file).length > 0;
  const row = (file: RecruitFile, nested: boolean, index: number) => (
    <li key={`${file.name}-${index}`} className={nested ? "recruit-files__nested" : undefined}>
      <PaperclipIcon className="size-3.5" aria-hidden />
      {file.url && !unpacked(file) ? (
        <button type="button" className="recruit-files__open" onClick={() => onOpen(file)}>
          {file.name}
        </button>
      ) : file.url ? (
        <a href={file.url} download={file.name}>
          {file.name}
        </a>
      ) : (
        <span>{file.name}</span>
      )}
      <span className="recruit-sub">{fmtSize(file.size)}</span>
    </li>
  );
  return (
    <ul className="recruit-files">
      {top.flatMap((file, index) => [row(file, false, index), ...inside(file).map((child, j) => row(child, true, index * 100 + j + 1))])}
    </ul>
  );
}

function ScoreForm({
  detail,
  stage,
  criteria,
  canEdit,
  token,
  compact = false,
  locked,
  onSaved,
}: {
  detail: RecruitApplicantDetail;
  stage: RecruitStage;
  criteria: RecruitCriterion[];
  canEdit: boolean;
  /** 내가 매길 수 없는 항목(다른 사람에게 배정된 서류 문제) */
  locked?: Set<string>;
  token: string;
  /** 채점 작업 화면(좁은 오른쪽 패널): 다른 채점자 표를 항목별 표 대신 합계·코멘트로 */
  compact?: boolean;
  onSaved: (next: RecruitApplicantDetail) => void;
}) {
  const others = detail.scores.filter((s) => s.stage === stage);
  const mine = others.find((s) => s.mine);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(criteria.map((c) => [c.id, mine?.scores[c.id]?.toString() ?? ""])),
  );
  const [comment, setComment] = useState(mine?.comment ?? "");
  // 면접은 맨 끝에 최종 의견(찬성·보류·반대)을 꼭 고른다
  const [verdict, setVerdict] = useState<RecruitVerdict | null>(mine?.verdict ?? null);
  const needVerdict = stage === "면접" && !verdict;
  const [saving, setSaving] = useState(false);
  const total = criteria.reduce((sum, c) => sum + (Number(values[c.id]) || 0), 0);
  const max = criteria.reduce((sum, c) => sum + c.max, 0);
  const invalid = criteria.some((c) => values[c.id] !== "" && (Number(values[c.id]) < 0 || Number(values[c.id]) > c.max));

  async function save() {
    setSaving(true);
    try {
      // 내가 매길 수 있는 항목만 보낸다. 비운 칸은 원래 점수가 있었으면 지운다(null).
      const scores: Record<string, number | null> = {};
      for (const c of criteria) {
        if (locked?.has(c.id)) continue;
        const v = values[c.id] ?? "";
        if (v !== "") scores[c.id] = Number(v);
        else if (typeof mine?.scores[c.id] === "number") scores[c.id] = null;
      }
      onSaved(await saveRecruitScore(detail.id, { stage, scores, comment, ...(stage === "면접" ? { verdict } : {}) }, token));
      toast.success(`${detail.name}님 ${stage} 점수를 저장했습니다.`);
    } catch (e) {
      toast.error(errorText(e, "점수를 저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }

  if (!criteria.length) return <p className="recruit-sub">설정 탭에서 {stage} 평가 항목을 먼저 정하세요.</p>;
  return (
    <div className="recruit-score">
      {!detail.track && <p className="recruit-sub">메일에서 전형(DA·DS)을 찾지 못해 공통 항목만 보입니다.</p>}
      {canEdit && (
        <div className="recruit-score__form">
          <h3>내 {stage} 점수</h3>
          {groupCriteria(criteria).map((cat) => (
            <div key={cat.category || "_"} className="score-cat">
              {cat.category && (
                <h4 className="score-cat__head">
                  {cat.category}
                  <span className="recruit-sub">
                    {fmtPoint(cat.groups.flatMap((g) => g.items).reduce((t, c) => t + (Number(values[c.id]) || 0), 0))} / {fmtPoint(sumMax(cat.groups.flatMap((g) => g.items)))}
                  </span>
                </h4>
              )}
              {cat.groups.map((grp) => (
                <div key={grp.group || "_"} className="score-grp">
                  {grp.group && <div className="score-grp__head">{grp.group}</div>}
                  {grp.items.map((c) => (
                    <label key={c.id} className="recruit-score__row">
                      <span>
                        {c.name}
                        {c.track && <TrackTag className="ml-2">{c.track}</TrackTag>}
                        {locked?.has(c.id) && <span className="recruit-sub"> · 다른 팀원 배정</span>}
                        {c.rule && <span className="score-rule">{c.rule}</span>}
                      </span>
                      <Input
                        type="number"
                        min={0}
                        max={c.max}
                        step="any"
                        inputMode="decimal"
                        disabled={locked?.has(c.id)}
                        value={values[c.id] ?? ""}
                        onChange={(event) => setValues({ ...values, [c.id]: event.target.value })}
                      />
                      <span className="recruit-sub">/ {fmtPoint(c.max)}</span>
                    </label>
                  ))}
                </div>
              ))}
            </div>
          ))}
          <div className="recruit-score__total">
            합계 {fmtPoint(total)} / {fmtPoint(max)}
          </div>
          <Textarea placeholder="코멘트" value={comment} onChange={(event) => setComment(event.target.value)} />
          {stage === "면접" && (
            <div className="verdict-pick" role="radiogroup" aria-label="최종 의견">
              <span>최종 의견</span>
              {VERDICTS.map((v) => (
                <button key={v} type="button" role="radio" aria-checked={verdict === v} className={`verdict-pick__opt verdict--${VERDICT_KEY[v]}`} onClick={() => setVerdict(v)}>
                  <span className="verdict-dot" aria-hidden />
                  {v}
                </button>
              ))}
            </div>
          )}
          {needVerdict && <p className="recruit-sub">최종 의견을 골라야 저장할 수 있습니다.</p>}
          <Button type="primary" onClick={save} disabled={saving || invalid || needVerdict}>
            저장
          </Button>
        </div>
      )}
      {!canEdit && <p className="recruit-sub">채점은 관리자와 HR팀, 배정된 면접관만 할 수 있습니다.</p>}
    </div>
  );
}

// ---------- 설정 ----------


// 숫자 칸은 글자로 들고 있는다(Number로 바로 바꾸면 지운 칸이 0이 돼 "60"을 치면 "060"이 된다).
type Draft = {
  documentWeight: string;
  interviewCount: string;
  scorePassCount: string;
  totalSelect: string;
  documentCriteria: CriterionDraft[];
  interviewCriteria: CriterionDraft[];
};
const text = (value: number | null) => (value === null ? "" : String(value));
const toDraft = (s: RecruitSetting): Draft => ({
  documentWeight: String(s.documentWeight),
  interviewCount: text(s.interviewCount),
  scorePassCount: text(s.scorePassCount),
  totalSelect: text(s.totalSelect),
  documentCriteria: s.documentCriteria.map(toCriterionDraft),
  interviewCriteria: s.interviewCriteria.map(toCriterionDraft),
});
const toCriterionDraft = (c: RecruitCriterion): CriterionDraft => ({
  id: c.id,
  name: c.name,
  max: String(c.max),
  track: c.track ?? null,
  category: c.category ?? "",
  group: c.group ?? "",
  rule: c.rule ?? "",
});
const count = (value: string) => (value.trim() === "" ? null : Math.round(Number(value)));
const isInt = (value: string, min: number, max: number) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

function NumberField({ label, value, onChange, suffix }: { label: string; value: string; onChange: (v: string) => void; suffix?: string }) {
  return (
    <label>
      {label}
      <span className="recruit-settings__number">
        <Input type="text" inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, ""))} />
        {suffix && <span className="recruit-sub">{suffix}</span>}
      </span>
    </label>
  );
}

function SettingsPane({
  token,
  setting,
  canEdit,
  onSaved,
}: {
  token: string;
  setting: RecruitSetting;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(setting));
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(toDraft(setting)), [setting]);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const weightOk = isInt(draft.documentWeight, 0, 100);
  const interviewWeight = weightOk ? 100 - Number(draft.documentWeight) : null;
  const criteriaOk = [...draft.documentCriteria, ...draft.interviewCriteria].every((c) => c.name.trim() && Number(c.max) > 0 && Number(c.max) <= 1000);

  async function save() {
    setSaving(true);
    try {
      const criteria = (list: CriterionDraft[]): RecruitCriterion[] => list.map((c) => ({
          id: c.id,
          name: c.name.trim(),
          max: Number(c.max),
          track: c.track,
          category: c.category.trim(),
          group: c.group.trim(),
          rule: c.rule,
        }));
      await saveRecruitSetting(
        {
          documentWeight: Number(draft.documentWeight),
          interviewCount: count(draft.interviewCount),
          scorePassCount: count(draft.scorePassCount),
          totalSelect: count(draft.totalSelect),
          documentCriteria: criteria(draft.documentCriteria),
          interviewCriteria: criteria(draft.interviewCriteria),
        },
        token,
      );
      toast.success(`${setting.cohort}기 모집 설정을 저장했습니다.`);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "설정을 저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="recruit-settings">
      <div className="recruit-settings__head">
        <strong>{setting.cohort}기 모집 설정</strong>
        {canEdit ? (
          <Button type="primary" onClick={save} disabled={saving || !weightOk || !criteriaOk}>
            저장
          </Button>
        ) : (
          <span className="recruit-sub">HR 팀장만 바꿀 수 있습니다</span>
        )}
      </div>
      <fieldset disabled={!canEdit} className="recruit-settings__row">
        <NumberField label="서류 비중" value={draft.documentWeight} onChange={(v) => set({ documentWeight: v })} suffix="%" />
        <label>
          면접 비중
          <span className="recruit-settings__number recruit-settings__auto">{interviewWeight === null ? "–" : `${interviewWeight}%`}</span>
        </label>
      </fieldset>
      <fieldset disabled={!canEdit} className="recruit-settings__row recruit-settings__row--3">
        <NumberField label="면접 볼 인원 (전형별)" value={draft.interviewCount} onChange={(v) => set({ interviewCount: v })} suffix="명" />
        <NumberField label="점수로 합격 (전형별 상위)" value={draft.scorePassCount} onChange={(v) => set({ scorePassCount: v })} suffix="명" />
        <NumberField label="총 선발 (전형별)" value={draft.totalSelect} onChange={(v) => set({ totalSelect: v })} suffix="명" />
      </fieldset>
      <CriteriaEditor
        label="서류"
        value={draft.documentCriteria}
        onChange={(documentCriteria) => set({ documentCriteria })}
        disabled={!canEdit}
        ruleHint="채점 규칙"
      />
      <CriteriaEditor
        label="면접"
        value={draft.interviewCriteria}
        onChange={(interviewCriteria) => set({ interviewCriteria })}
        disabled={!canEdit}
        ruleHint="채점 규칙 (예: ~까지 말하면 3점, 재질문으로 보충하면 -1)"
      />
    </div>
  );
}
