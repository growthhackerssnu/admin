import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { PaperclipIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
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
  saveRecruitScore,
  saveRecruitSetting,
  syncRecruitMail,
  type RecruitApplicantDetail,
  type RecruitApplicantRow,
  type RecruitBoard,
  type RecruitCriterion,
  type RecruitSetting,
  type RecruitSchedule,
  type RecruitStage,
  type RecruitTrack,
} from "../hr/lib/api";
import { AssignPane, MyQuestions } from "./GradeByQuestion";
import { ReviewWorkspace, type RecruitFile } from "./ReviewWorkspace";
import { Timetable } from "./Timetable";
import "./recruit.css";

// /hr/recruit — 지원자 검토. recruit@ghsnu.com으로 온 지원 메일을 서버가 지원자별로 묶어 둔다(apps/backend/src/hr/lib/recruit.ts).
// 탭: 지원자(메일·지원서·퀘스트 첨부) / 서류 채점 / 면접 채점 / 설정(기수·비중·평가 항목). 주소의 ?tab=·?a=(지원자)로 연다.
// 채점·설정은 관리자와 HR팀만, 나머지 학회원은 읽기만 한다.

type Tab = "applicants" | "document" | "interview" | "settings";
// 서류 채점 탭 안의 보기: 내 문제(배정된 문제를 지원자 전원에게) / 지원자별 / 배정(팀장)
type DocView = "mine" | "applicants" | "assign";
// 면접 채점 탭 안의 보기: 타임테이블(일시·면접관) / 지원자별 채점
type InterviewView = "timetable" | "applicants";
const STAGE_OF: Partial<Record<Tab, RecruitStage>> = { document: "서류", interview: "면접" };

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

  function load() {
    if (!token) return;
    getRecruitBoard(token, cohort)
      .then(setBoard)
      .catch((e) => setError(errorText(e, "지원자 목록을 불러오지 못했습니다.")));
  }
  useEffect(() => {
    if (session === null) navigate("/login", { replace: true });
    else load();
  }, [session, cohort]);

  const go = (next: { tab?: Tab; a?: string | null; view?: DocView; iview?: InterviewView }) =>
    setParams(
      (p) => {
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

  return (
    <AppShell role={role} current="recruit">
      <main className="recruit-page">
        <PageHeader
          eyebrow="HR"
          title="지원자 검토"
          subtitle={`${setting.cohort}기 모집 · 지원자 ${board.applicants.length}명`}
          actions={
            <div className="recruit-actions">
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
            <TabsTrigger value="document">서류 채점</TabsTrigger>
            <TabsTrigger value="interview">면접 채점</TabsTrigger>
            <TabsTrigger value="settings">설정</TabsTrigger>
          </TabsList>
          {(["applicants", "document", "interview"] as const).map((t) => (
              <TabsContent key={t} value={t}>
                {t === "document" && (
                  <div className="recruit-views" role="tablist" aria-label="서류 채점 보기">
                    {(
                      [
                        ["mine", "내 문제"],
                        ["applicants", "지원자별"],
                        ...(board.canEditSettings ? [["assign", "문제별 배정"]] : []),
                      ] as [DocView, string][]
                    ).map(([v, label]) => (
                      <button key={v} type="button" role="tab" aria-selected={docView === v} className="recruit-review__tab" onClick={() => go({ view: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {t === "interview" && (
                  <div className="recruit-views" role="tablist" aria-label="면접 보기">
                    {(
                      [
                        ["timetable", "타임테이블"],
                        ["applicants", "지원자별 채점"],
                      ] as [InterviewView, string][]
                    ).map(([v, label]) => (
                      <button key={v} type="button" role="tab" aria-selected={interviewView === v} className="recruit-review__tab" onClick={() => go({ iview: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {t === "interview" && interviewView === "timetable" ? (
                  <Timetable board={board} token={token} onSaved={load} />
                ) : t === "document" && docView === "mine" ? (
                  <MyQuestions board={board} token={token} onSaved={load} />
                ) : t === "document" && docView === "assign" && board.canEditSettings ? (
                  <AssignPane board={board} token={token} onSaved={load} />
                ) : (
                <ApplicantsPane
                  tab={t}
                  token={token}
                  board={board}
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
          </TabsContent>
        </Tabs>
      </main>
    </AppShell>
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
  const cutoff = (row: RecruitApplicantRow, index: number) => {
    if (stage === "서류" && setting.interviewCount !== null && row.document.average !== null && index < setting.interviewCount) return "면접";
    if (stage === "면접" && setting.scorePassCount !== null && row.final !== null && index < setting.scorePassCount) return "점수 합격";
    return null;
  };

  if (!rows.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>아직 들어온 지원 메일이 없습니다. recruit@ghsnu.com 메일은 10분마다 들어옵니다.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  return (
    <>
      {stage && (
        <p className="recruit-sub recruit-counts">
          {stage === "서류"
            ? `면접 ${setting.interviewCount ?? "–"}명 · 서류 ${setting.documentWeight}% 반영`
            : `총 선발 ${setting.totalSelect ?? "–"}명 중 점수 합격 ${setting.scorePassCount ?? "–"}명${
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
                  {stage && <span className="recruit-rank">{index + 1}</span>}
                  {row.name}
                  <span className="recruit-badge recruit-badge--track">{row.track ?? "전형?"}</span>
                  {cutoff(row, index) && <span className="recruit-badge">{cutoff(row, index)}</span>}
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
          {detail.name} <span className="recruit-badge recruit-badge--track">{detail.track ?? "전형 모름"}</span>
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
              {detail.name} <span className="recruit-badge recruit-badge--track">{detail.track ?? "전형 모름"}</span>
            </SheetTitle>
          </SheetHeader>
          {viewing !== undefined && (
            <ReviewWorkspace
              files={files}
              initial={viewing ?? undefined}
              side={
                <>
                  <div className="recruit-review__stages" role="tablist">
                    {(["서류", "면접"] as const).map((s) => (
                      <button key={s} type="button" role="tab" aria-selected={scoreStage === s} className="recruit-review__tab" onClick={() => setScoreStage(s)}>
                        {s}
                      </button>
                    ))}
                  </div>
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
      onSaved(await saveRecruitScore(detail.id, { stage, scores, comment }, token));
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
          {criteria.map((c) => (
            <label key={c.id} className="recruit-score__row">
              <span>
                {c.name}
                {locked?.has(c.id) && <span className="recruit-sub"> · 다른 팀원 배정</span>}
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
              <span className="recruit-sub">/ {c.max}</span>
            </label>
          ))}
          <div className="recruit-score__total">
            합계 {total} / {max}
          </div>
          <Textarea placeholder="코멘트" value={comment} onChange={(event) => setComment(event.target.value)} />
          <Button type="primary" onClick={save} disabled={saving || invalid}>
            저장
          </Button>
        </div>
      )}
      <h3>채점 현황</h3>
      {others.length && compact ? (
        <ul className="recruit-grades-compact">
          {others.map((s) => (
            <li key={s.graderId}>
              <strong>{s.graderName}</strong>{" "}
              <span className="recruit-sub">
                {criteria.reduce((sum, c) => sum + (s.scores[c.id] ?? 0), 0)} / {max}
              </span>
              {s.comment && <p className="recruit-grades__comment">{s.comment}</p>}
            </li>
          ))}
        </ul>
      ) : others.length ? (
        <table className="recruit-grades">
          <thead>
            <tr>
              <th>채점자</th>
              {criteria.map((c) => (
                <th key={c.id}>{c.name}</th>
              ))}
              <th>코멘트</th>
            </tr>
          </thead>
          <tbody>
            {others.map((s) => (
              <tr key={s.graderId}>
                <td>{s.graderName}</td>
                {criteria.map((c) => (
                  <td key={c.id}>{s.scores[c.id] ?? "–"}</td>
                ))}
                <td className="recruit-grades__comment">{s.comment}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="recruit-sub">아직 채점한 사람이 없습니다.</p>
      )}
    </div>
  );
}

// ---------- 설정 ----------

const newId = () => Math.random().toString(36).slice(2, 10);

// 숫자 칸은 글자로 들고 있는다(Number로 바로 바꾸면 지운 칸이 0이 돼 "60"을 치면 "060"이 된다).
type CriterionDraft = { id: string; name: string; max: string; track: RecruitTrack | null };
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
  documentCriteria: s.documentCriteria.map((c) => ({ ...c, max: String(c.max), track: c.track ?? null })),
  interviewCriteria: s.interviewCriteria.map((c) => ({ ...c, max: String(c.max), track: c.track ?? null })),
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
  const criteriaOk = [...draft.documentCriteria, ...draft.interviewCriteria].every((c) => c.name.trim() && isInt(c.max, 1, 1000));

  async function save() {
    setSaving(true);
    try {
      const criteria = (list: CriterionDraft[]): RecruitCriterion[] => list.map((c) => ({ id: c.id, name: c.name.trim(), max: Number(c.max), track: c.track }));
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

  const criteriaEditor = (key: "documentCriteria" | "interviewCriteria", label: string) => (
    <fieldset className="recruit-settings__criteria" disabled={!canEdit}>
      <legend>{label} 평가 항목</legend>
      <p className="recruit-sub">
        {(["DA", "DS"] as const)
          .map((t) => `${t} 만점 ${criteriaFor(draft[key].map((c) => ({ ...c, max: Number(c.max) || 0 })), t).reduce((sum, c) => sum + c.max, 0)}점`)
          .join(" · ")}{" "}
        (공통 + 그 전형 항목. 점수는 100점으로 환산)
      </p>
      {draft[key].map((c, index) => {
        const update = (patch: Partial<CriterionDraft>) => set({ [key]: draft[key].map((x, i) => (i === index ? { ...x, ...patch } : x)) });
        return (
          <div key={c.id} className="recruit-settings__criterion">
            <select
              className="recruit-settings__track"
              aria-label="전형"
              value={c.track ?? ""}
              onChange={(event) => update({ track: (event.target.value || null) as RecruitTrack | null })}
            >
              <option value="">공통</option>
              <option value="DA">DA</option>
              <option value="DS">DS</option>
            </select>
            <Input placeholder="항목 이름" value={c.name} onChange={(event) => update({ name: event.target.value })} />
            <Input type="text" inputMode="numeric" aria-label="만점" value={c.max} onChange={(event) => update({ max: event.target.value.replace(/[^0-9]/g, "") })} />
            <span className="recruit-sub">점</span>
            {canEdit && (
              <Button type="text" aria-label="항목 지우기" onClick={() => set({ [key]: draft[key].filter((_, i) => i !== index) })}>
                <Trash2Icon className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        );
      })}
      {canEdit && (
        <Button type="text" onClick={() => set({ [key]: [...draft[key], { id: newId(), name: "", max: "10", track: null }] })}>
          <PlusIcon className="size-4" aria-hidden /> 항목 추가
        </Button>
      )}
    </fieldset>
  );

  return (
    <div className="recruit-settings">
      <div className="recruit-settings__head">
        <p className="recruit-sub">
          {setting.cohort}기 모집(운영 기수 + 1). {setting.saved ? "" : "아직 저장하지 않은 기본값입니다. "}
          recruit@ghsnu.com 지원 메일은 이 기수로 모입니다.
        </p>
        {canEdit ? (
          <Button type="primary" onClick={save} disabled={saving || !weightOk || !criteriaOk}>
            저장
          </Button>
        ) : (
          <p className="recruit-sub">모집 설정은 관리자와 HR 팀장만 바꿀 수 있습니다.</p>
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
        <NumberField label="면접 볼 인원" value={draft.interviewCount} onChange={(v) => set({ interviewCount: v })} suffix="명" />
        <NumberField label="점수만으로 합격" value={draft.scorePassCount} onChange={(v) => set({ scorePassCount: v })} suffix="명" />
        <NumberField label="총 선발 인원" value={draft.totalSelect} onChange={(v) => set({ totalSelect: v })} suffix="명" />
      </fieldset>
      <p className="recruit-sub">
        서류 채점 탭은 서류 점수 상위 면접 인원까지, 면접 채점 탭은 최종 점수(서류 × 서류 비중 + 면접 × 면접 비중) 상위 점수 합격 인원까지 표시합니다.
        총 선발 인원에서 점수 합격 인원을 뺀 자리는 논의로 정합니다.
      </p>
      {criteriaEditor("documentCriteria", "서류")}
      {criteriaEditor("interviewCriteria", "면접")}
    </div>
  );
}
