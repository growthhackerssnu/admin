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
  type RecruitStage,
} from "../hr/lib/api";
import "./recruit.css";

// /hr/recruit — 지원자 검토. recruit@ghsnu.com으로 온 지원 메일을 서버가 지원자별로 묶어 둔다(apps/backend/src/hr/lib/recruit.ts).
// 탭: 지원자(메일·지원서·퀘스트 첨부) / 서류 채점 / 면접 채점 / 설정(기수·비중·평가 항목). 주소의 ?tab=·?a=(지원자)로 연다.
// 채점·설정은 관리자와 HR팀만, 나머지 학회원은 읽기만 한다.

type Tab = "applicants" | "document" | "interview" | "settings";
const STAGE_OF: Partial<Record<Tab, RecruitStage>> = { document: "서류", interview: "면접" };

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

  const go = (next: { tab?: Tab; a?: string | null }) =>
    setParams(
      (p) => {
        if (next.tab) p.set("tab", next.tab);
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
          subtitle={setting ? `${setting.cohort}기 · 지원자 ${board.applicants.length}명` : undefined}
          actions={
            <div className="recruit-actions">
              {board.cohorts.length > 1 && (
                <select
                  className="recruit-cohort"
                  value={setting?.cohort}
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
              {board.canEdit && setting && (
                <Button onClick={sync} disabled={syncing}>
                  <RefreshCwIcon className="size-4" aria-hidden /> 메일 가져오기
                </Button>
              )}
            </div>
          }
        />
        <Tabs value={setting ? tab : "settings"} onValueChange={(next) => go({ tab: next as Tab })}>
          <TabsList>
            <TabsTrigger value="applicants" disabled={!setting}>지원자</TabsTrigger>
            <TabsTrigger value="document" disabled={!setting}>서류 채점</TabsTrigger>
            <TabsTrigger value="interview" disabled={!setting}>면접 채점</TabsTrigger>
            <TabsTrigger value="settings">설정</TabsTrigger>
          </TabsList>
          {setting &&
            (["applicants", "document", "interview"] as const).map((t) => (
              <TabsContent key={t} value={t}>
                <ApplicantsPane
                  tab={t}
                  token={token}
                  board={board}
                  setting={setting}
                  selected={selected}
                  onSelect={(a) => go({ a })}
                  onSaved={load}
                />
              </TabsContent>
            ))}
          <TabsContent value="settings">
            <SettingsPane
              token={token}
              setting={setting}
              canEdit={board.canEdit}
              onSaved={(saved) => {
                setCohort(saved.cohort);
                load();
              }}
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

  if (!rows.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>아직 들어온 지원 메일이 없습니다. recruit@ghsnu.com 메일은 10분마다 들어옵니다.</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  return (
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
          {rows.map((row) => (
            <tr key={row.id} className={row.id === selected ? "is-selected" : undefined} onClick={() => onSelect(row.id)}>
              <td>
                <div className="recruit-name">{row.name}</div>
                <div className="recruit-sub">{row.email}</div>
              </td>
              {stage === "서류" && <td>{fmtScore(row.document.average)}<span className="recruit-sub"> ({row.document.graders})</span></td>}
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
            onSaved={onSaved}
          />
        ) : (
          <p className="recruit-sub">왼쪽에서 지원자를 고르세요.</p>
        )}
      </section>
    </div>
  );
}

function ApplicantDetail({
  id,
  token,
  stage,
  setting,
  canEdit,
  onSaved,
}: {
  id: string;
  token: string;
  stage?: RecruitStage;
  setting: RecruitSetting;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [detail, setDetail] = useState<RecruitApplicantDetail>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    getRecruitApplicant(id, token)
      .then(setDetail)
      .catch((e) => setError(errorText(e, "지원자를 불러오지 못했습니다.")));
  }, [id, token]);

  if (error) return <p className="recruit-error">{error}</p>;
  if (!detail) return <Spinner />;
  const files = detail.mails.flatMap((mail) => mail.attachments);

  return (
    <div className="recruit-detail__body">
      <header>
        <h2>{detail.name}</h2>
        <a className="recruit-sub" href={`mailto:${detail.email}`}>{detail.email}</a>
      </header>
      {stage ? (
        <>
          <FileList files={files} />
          <ScoreForm
            key={stage}
            detail={detail}
            stage={stage}
            criteria={stage === "서류" ? setting.documentCriteria : setting.interviewCriteria}
            canEdit={canEdit}
            token={token}
            onSaved={(next) => {
              setDetail(next);
              onSaved();
            }}
          />
        </>
      ) : (
        detail.mails.map((mail) => (
          <article key={mail.messageId} className="recruit-mail">
            <div className="recruit-mail__head">
              <strong>{mail.subject || "(제목 없음)"}</strong>
              <span className="recruit-sub">{fmtDate(mail.receivedAt)}</span>
            </div>
            <FileList files={mail.attachments} />
            {mail.body && <pre className="recruit-mail__body">{mail.body}</pre>}
          </article>
        ))
      )}
    </div>
  );
}

function FileList({ files }: { files: RecruitApplicantDetail["mails"][number]["attachments"] }) {
  if (!files.length) return <p className="recruit-sub">첨부 파일 없음</p>;
  return (
    <ul className="recruit-files">
      {files.map((file, index) => (
        <li key={`${file.name}-${index}`}>
          <PaperclipIcon className="size-3.5" aria-hidden />
          {file.url ? (
            <a href={file.url} target="_blank" rel="noreferrer">
              {file.name}
            </a>
          ) : (
            <span>{file.name}</span>
          )}
          <span className="recruit-sub">{fmtSize(file.size)}</span>
        </li>
      ))}
    </ul>
  );
}

function ScoreForm({
  detail,
  stage,
  criteria,
  canEdit,
  token,
  onSaved,
}: {
  detail: RecruitApplicantDetail;
  stage: RecruitStage;
  criteria: RecruitCriterion[];
  canEdit: boolean;
  token: string;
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
      const scores = Object.fromEntries(
        Object.entries(values)
          .filter(([, v]) => v !== "")
          .map(([k, v]) => [k, Number(v)]),
      );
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
      {canEdit && (
        <div className="recruit-score__form">
          <h3>내 {stage} 점수</h3>
          {criteria.map((c) => (
            <label key={c.id} className="recruit-score__row">
              <span>{c.name}</span>
              <Input
                type="number"
                min={0}
                max={c.max}
                step="any"
                inputMode="decimal"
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
      {others.length ? (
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

function SettingsPane({
  token,
  setting,
  canEdit,
  onSaved,
}: {
  token: string;
  setting: RecruitSetting | null;
  canEdit: boolean;
  onSaved: (saved: RecruitSetting) => void;
}) {
  const [draft, setDraft] = useState<RecruitSetting>(
    setting ?? { cohort: 1, documentWeight: 50, interviewWeight: 50, documentCriteria: [], interviewCriteria: [] },
  );
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (setting) setDraft(setting);
  }, [setting]);

  async function save() {
    setSaving(true);
    try {
      onSaved(await saveRecruitSetting(draft, token));
      toast.success(`${draft.cohort}기 설정을 저장했습니다.`);
    } catch (e) {
      toast.error(errorText(e, "설정을 저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }

  const criteriaEditor = (key: "documentCriteria" | "interviewCriteria", label: string) => (
    <fieldset className="recruit-settings__criteria" disabled={!canEdit}>
      <legend>{label} 평가 항목</legend>
      {draft[key].map((c, index) => (
        <div key={c.id} className="recruit-settings__criterion">
          <Input
            placeholder="항목 이름"
            value={c.name}
            onChange={(event) =>
              setDraft({ ...draft, [key]: draft[key].map((x, i) => (i === index ? { ...x, name: event.target.value } : x)) })
            }
          />
          <Input
            type="number"
            min={1}
            aria-label="만점"
            value={c.max}
            onChange={(event) =>
              setDraft({ ...draft, [key]: draft[key].map((x, i) => (i === index ? { ...x, max: Number(event.target.value) } : x)) })
            }
          />
          <span className="recruit-sub">점</span>
          {canEdit && (
            <Button type="text" aria-label="항목 지우기" onClick={() => setDraft({ ...draft, [key]: draft[key].filter((_, i) => i !== index) })}>
              <Trash2Icon className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <Button type="text" onClick={() => setDraft({ ...draft, [key]: [...draft[key], { id: newId(), name: "", max: 10 }] })}>
          <PlusIcon className="size-4" aria-hidden /> 항목 추가
        </Button>
      )}
    </fieldset>
  );

  return (
    <div className="recruit-settings">
      {!setting && <p className="recruit-sub">먼저 기수와 평가 항목을 정하면 그 기수로 지원 메일을 모으기 시작합니다.</p>}
      <fieldset disabled={!canEdit} className="recruit-settings__row">
        <label>
          기수
          <Input type="number" min={1} value={draft.cohort} onChange={(event) => setDraft({ ...draft, cohort: Number(event.target.value) })} />
        </label>
        <label>
          서류 비중
          <Input
            type="number"
            min={0}
            max={100}
            value={draft.documentWeight}
            onChange={(event) => setDraft({ ...draft, documentWeight: Number(event.target.value) })}
          />
        </label>
        <label>
          면접 비중
          <Input
            type="number"
            min={0}
            max={100}
            value={draft.interviewWeight}
            onChange={(event) => setDraft({ ...draft, interviewWeight: Number(event.target.value) })}
          />
        </label>
      </fieldset>
      <p className="recruit-sub">
        최종 점수 = 서류 평균 × {draft.documentWeight} + 면접 평균 × {draft.interviewWeight}를 비중 합으로 나눈 값(각 단계는 100점 만점으로 바꿔 채점자 평균).
        기수 번호를 바꿔 저장하면 새 기수가 만들어지고, 가장 큰 기수로 메일을 모읍니다.
      </p>
      {criteriaEditor("documentCriteria", "서류")}
      {criteriaEditor("interviewCriteria", "면접")}
      {canEdit ? (
        <Button
          type="primary"
          onClick={save}
          disabled={saving || [...draft.documentCriteria, ...draft.interviewCriteria].some((c) => !c.name.trim() || !(c.max > 0))}
        >
          저장
        </Button>
      ) : (
        <p className="recruit-sub">설정은 관리자와 HR팀만 바꿀 수 있습니다.</p>
      )}
    </div>
  );
}
