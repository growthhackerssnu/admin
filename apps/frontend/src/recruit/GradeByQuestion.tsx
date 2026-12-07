import { TrackTag } from "@/components/ui/track-tag";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, FileTextIcon, TriangleAlertIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LoadingScreen } from "../lib/LoadingScreen";
import { RoundAvatar } from "@/components/ui/person-avatar";
import { Spinner } from "@/components/ui/spinner";
import { ChipPicker, type ChipOption } from "@/projects/components/ChipPicker";
import {
  ApiClientError,
  getRecruitApplicant,
  saveRecruitAssignments,
  saveRecruitScore,
  type RecruitApplicantDetail,
  type RecruitApplicantRow,
  type RecruitBoard,
  type RecruitCriterion,
  type RecruitAiItem,
  type RecruitPerson,
  saveRecruitAiModel,
  startRecruitAiGrading,
} from "../hr/lib/api";
import { ReviewWorkspace, runFilesFor, type RecruitFile } from "./ReviewWorkspace";
import { fmtPoint, pathOf } from "./criteria";

// 서류 채점은 지원자별이 아니라 문제별로 한다: HR 팀장이 서류 항목마다 HR팀원 n명을 배정하고(AssignPane),
// 각 팀원은 자기 문제를 골라 지원자 전원을 한 줄씩 빠르게 매긴다(MyQuestions). 점수는 항목마다 매긴 사람들의 평균.

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const appliesTo = (c: RecruitCriterion, row: RecruitApplicantRow) => !c.track || c.track === row.track;
const assignedTo = (board: RecruitBoard, c: RecruitCriterion) => board.setting.documentAssignments[c.id] ?? [];

/** 사람 사진 줄. 아직 안 한 사람(pending)은 흐리게. */
export function Faces({ people, done, pending = [] }: { people: RecruitPerson[]; done: string[]; pending?: string[] }) {
  const byId = new Map(people.map((p) => [p.id, p]));
  const list = [...done.map((id) => ({ id, on: true })), ...pending.filter((id) => !done.includes(id)).map((id) => ({ id, on: false }))];
  if (!list.length) return <span className="recruit-sub">–</span>;
  return (
    <span className="faces">
      {list.map(({ id, on }) => {
        const p = byId.get(id);
        return (
          <span key={id} className={on ? "faces__one" : "faces__one faces__one--pending"} title={`${p?.displayName ?? "?"}${on ? "" : " (아직)"}`}>
            <RoundAvatar src={p?.photo} name={p?.displayName ?? "?"} size={22} />
          </span>
        );
      })}
    </span>
  );
}

/** 내가 채점할 문제: 나에게 배정된 것 + 아무도 배정 안 된 것. */
export function myCriteria(board: RecruitBoard) {
  return board.setting.documentCriteria.filter((c) => {
    const a = assignedTo(board, c);
    return !a.length || a.includes(board.me);
  });
}

/** 항목 이름으로 먼저 열 파일을 고른다: "Q1" → Quest_1, "Q2" → Quest_2, "(PDF)" → 답안 PDF. 못 고르면 첫 파일. */
function fileFor(c: RecruitCriterion, files: RecruitFile[]) {
  const name = c.name;
  const find = (re: RegExp) => files.find((f) => re.test(f.name));
  if (/PDF/i.test(name)) return find(/답안|quest_?2.*\.pdf/i) ?? find(/\.pdf$/i);
  if (/Q2/i.test(name)) return find(/quest_?2.*\.ipynb$/i);
  if (/Q1/i.test(name)) return find(/quest_?1.*\.ipynb$/i);
  if (/지원서/.test(name)) return find(/지원.*\.pdf$/i);
  return undefined;
}

// ---------- 내 문제 ----------

export function MyQuestions({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const mine = myCriteria(board);
  const [criterionId, setCriterionId] = useState(mine[0]?.id);
  const criterion = mine.find((c) => c.id === criterionId) ?? mine[0];
  const rows = useMemo(() => (criterion ? board.applicants.filter((r) => appliesTo(criterion, r)) : []), [board.applicants, criterion]);
  const [open, setOpen] = useState<number>(); // 파일 보기 중인 지원자 줄 번호

  if (!board.canEdit) return null;
  if (!board.setting.documentCriteria.length) return <p className="recruit-sub">설정 탭에서 서류 평가 항목을 먼저 정하세요.</p>;
  if (!criterion) return <p className="recruit-sub">나에게 배정된 서류 문제가 없어요.</p>;
  const doneOf = (c: RecruitCriterion) => board.applicants.filter((r) => appliesTo(c, r) && typeof r.myDocumentScores[c.id] === "number").length;
  const totalOf = (c: RecruitCriterion) => board.applicants.filter((r) => appliesTo(c, r)).length;

  return (
    <div className="grade">
      <div className="grade__questions" role="tablist" aria-label="내 문제">
        {mine.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === criterion.id}
            className="grade__question"
            onClick={() => setCriterionId(c.id)}
          >
            {pathOf(c) && <span className="recruit-sub">{pathOf(c)}</span>}
            <span className="grade__question-name">{c.name}</span>
            <span className="recruit-sub">
              {c.track ?? "공통"} · {fmtPoint(c.max)}점 · {doneOf(c)}/{totalOf(c)}
            </span>
          </button>
        ))}
      </div>
      <section className="grade__sheet">
        <header className="grade__head">
          {pathOf(criterion) && <div className="recruit-sub">{pathOf(criterion)}</div>}
          <h3>{criterion.name}</h3>
          {criterion.rule && <p className="score-rule">{criterion.rule}</p>}
          <span className="recruit-sub">
            {fmtPoint(criterion.max)}점 만점 · {doneOf(criterion)}/{totalOf(criterion)}명 채점
          </span>
        </header>
        {rows.length ? (
          <table className="recruit-list grade__table">
            <thead>
              <tr>
                <th>지원자</th>
                <th>내 점수</th>
                <th>채점한 사람</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.id} className={open === index ? "is-selected" : undefined}>
                  <td>
                    <div className="recruit-name">
                      {row.name}
                      <TrackTag className="ml-2">{row.track ?? "전형?"}</TrackTag>
                    </div>
                  </td>
                  <td>
                    <ScoreCell
                      key={`${row.id}-${criterion.id}`}
                      token={token}
                      applicantId={row.id}
                      criterion={criterion}
                      value={row.myDocumentScores[criterion.id]}
                      onSaved={onSaved}
                      tabIndex={index}
                      ai={row.ai?.status === "done" ? row.ai.items[criterion.id] : undefined}
                    />
                    {row.ai?.status === "done" && row.ai.items[criterion.id] && (
                      <div className="ai-reason" title={row.ai.items[criterion.id]!.evidence}>
                        {row.ai.flags.length > 0 && (
                          <span className="ai-flag" title={row.ai.flags.join("\n")}>
                            <TriangleAlertIcon className="ai-flag__icon" aria-label="AI 주의" />{" "}
                          </span>
                        )}
                        {row.ai.items[criterion.id]!.reason}
                      </div>
                    )}
                  </td>
                  <td>
                    <Faces people={board.graders} done={row.documentGraders[criterion.id] ?? []} pending={assignedTo(board, criterion)} />
                  </td>
                  <td>
                    <Button type="text" onClick={() => setOpen(index)}>
                      <FileTextIcon className="size-4" aria-hidden /> 파일 보기
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="recruit-sub">이 문제를 채점할 지원자가 없어요.</p>
        )}
      </section>
      <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
        <DialogContent className="recruit-review-sheet" aria-describedby={undefined}>
          {open !== undefined && rows[open] && (
            <FocusReview
              key={`${rows[open].id}-${criterion.id}`}
              token={token}
              row={rows[open]}
              criterion={criterion}
              position={`${open + 1} / ${rows.length}`}
              runFiles={runFilesFor(board.questData, rows[open].track)}
              onPrev={open > 0 ? () => setOpen(open - 1) : undefined}
              onNext={open < rows.length - 1 ? () => setOpen(open + 1) : undefined}
              onSaved={onSaved}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 점수 칸 하나: 바꾼 뒤 칸을 떠나거나 Enter를 누르면 저장(Enter는 다음 줄 칸으로). 비우면 지운다. */
function ScoreCell({
  token,
  applicantId,
  criterion,
  value,
  onSaved,
  tabIndex,
  autoFocus,
  onEnter,
  ai,
}: {
  token: string;
  applicantId: string;
  criterion: RecruitCriterion;
  value: number | undefined;
  /** AI 가채점 — 칸이 비어 있을 때 Enter(또는 칩)면 이 점수로 승인 */
  ai?: RecruitAiItem;
  onSaved: () => void;
  tabIndex?: number;
  autoFocus?: boolean;
  onEnter?: () => void;
}) {
  const saved = value === undefined ? "" : String(value);
  const [text, setText] = useState(saved);
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const last = useRef(saved);
  const invalid = text !== "" && (!Number.isFinite(Number(text)) || Number(text) < 0 || Number(text) > criterion.max);

  async function commit(override?: string) {
    const next = override ?? text;
    if (next === last.current || (override === undefined && invalid)) return;
    setState("saving");
    try {
      await saveRecruitScore(applicantId, { stage: "서류", scores: { [criterion.id]: next === "" ? null : Number(next) } }, token);
      if (override !== undefined) setText(override);
      last.current = next;
      setState("saved");
      onSaved();
    } catch (e) {
      setState("idle");
      toast.error(errorText(e, "점수를 저장하지 못했습니다."));
    }
  }

  return (
    <span className="grade__cell">
      <Input
        type="number"
        inputMode="decimal"
        step="any"
        min={0}
        max={criterion.max}
        value={text}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        aria-label={`${criterion.name} 점수`}
        data-grade-row={tabIndex}
        onChange={(event) => {
          setText(event.target.value);
          setState("idle");
        }}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          // 빈 칸에서 Enter = AI 점수 승인
          const accept = text === "" && ai ? String(ai.score) : undefined;
          void commit(accept).then(() => {
            if (onEnter) return onEnter();
            // 다음 줄 점수 칸으로
            const next = document.querySelector<HTMLInputElement>(`[data-grade-row="${(tabIndex ?? 0) + 1}"]`);
            next?.focus();
            next?.select();
          });
        }}
      />
      <span className="recruit-sub">/ {fmtPoint(criterion.max)}</span>
      {ai && (
        <button
          type="button"
          className={`ai-chip${text === String(ai.score) ? " is-same" : ""}`}
          title={`AI 근거: ${ai.reason}${ai.evidence ? `\n인용: ${ai.evidence}` : ""}\n(빈 칸에서 Enter 또는 눌러서 승인)`}
          onClick={() => void commit(String(ai.score))}
        >
          AI {fmtPoint(ai.score)}
        </button>
      )}
      {state === "saving" && <Spinner className="size-3.5" />}
      {state === "saved" && <CheckIcon className="size-4 grade__ok" aria-label="저장됨" />}
    </span>
  );
}

/** 파일 보며 이 문제 하나만 매기는 화면. 이전·다음 지원자로 넘긴다. */
function FocusReview({
  token,
  row,
  criterion,
  position,
  runFiles,
  onPrev,
  onNext,
  onSaved,
}: {
  token: string;
  row: RecruitApplicantRow;
  criterion: RecruitCriterion;
  position: string;
  runFiles: { name: string; url: string }[];
  onPrev?: () => void;
  onNext?: () => void;
  onSaved: () => void;
}) {
  const [detail, setDetail] = useState<RecruitApplicantDetail>();
  useEffect(() => {
    getRecruitApplicant(row.id, token)
      .then(setDetail)
      .catch((e) => toast.error(errorText(e, "지원자 파일을 불러오지 못했습니다.")));
  }, [row.id, token]);
  const files = detail?.mails.flatMap((m) => m.attachments) ?? [];

  return (
    <>
      <DialogHeader className="recruit-review-sheet__head">
        <DialogTitle>
          {row.name} <TrackTag className="ml-2">{row.track ?? "전형 모름"}</TrackTag>
          <span className="recruit-sub"> · {position}</span>
        </DialogTitle>
      </DialogHeader>
      {!detail ? (
        <LoadingScreen inline />
      ) : (
        <ReviewWorkspace
          files={files}
          initial={fileFor(criterion, files)}
          runFiles={runFiles}
          side={
            <div className="grade__focus">
              {pathOf(criterion) && <div className="recruit-sub">{pathOf(criterion)}</div>}
              <h3>{criterion.name}</h3>
              {criterion.rule && <p className="score-rule">{criterion.rule}</p>}
              <ScoreCell
                token={token}
                applicantId={row.id}
                criterion={criterion}
                value={row.myDocumentScores[criterion.id]}
                onSaved={onSaved}
                autoFocus
                onEnter={onNext}
                ai={row.ai?.status === "done" ? row.ai.items[criterion.id] : undefined}
              />
              {row.ai?.status === "done" && row.ai.items[criterion.id] && (
                <div className="ai-box">
                  <strong>AI 가채점 {fmtPoint(row.ai.items[criterion.id]!.score)}점</strong>
                  <p>{row.ai.items[criterion.id]!.reason}</p>
                  {row.ai.items[criterion.id]!.evidence && <blockquote>{row.ai.items[criterion.id]!.evidence}</blockquote>}
                  {row.ai.flags.map((f) => (
                    <p key={f} className="ai-flag">
                      <TriangleAlertIcon className="ai-flag__icon" aria-hidden /> {f}
                    </p>
                  ))}
                </div>
              )}
              <div className="grade__nav">
                <Button onClick={onPrev} disabled={!onPrev}>
                  <ChevronLeftIcon className="size-4" aria-hidden /> 이전
                </Button>
                <Button onClick={onNext} disabled={!onNext}>
                  다음 <ChevronRightIcon className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          }
        />
      )}
    </>
  );
}

// ---------- 배정 (HR 팀장·관리자) ----------

export function AssignPane({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const criteria = board.setting.documentCriteria;
  const [draft, setDraft] = useState<Record<string, string[]>>(() => ({ ...board.setting.documentAssignments }));
  const [perQuestion, setPerQuestion] = useState("2");
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft({ ...board.setting.documentAssignments }), [board.setting.documentAssignments]);
  const name = new Map(board.graders.map((g) => [g.id, g.displayName]));
  const changed = JSON.stringify(draft) !== JSON.stringify(board.setting.documentAssignments);

  // 사람별 부담: 맡은 문제 수와 배점 합 × 그 문제를 받는 지원자 수
  const load = (id: string) => {
    const mine = criteria.filter((c) => (draft[c.id] ?? []).includes(id));
    const work = mine.reduce((sum, c) => sum + board.applicants.filter((r) => appliesTo(c, r)).length, 0);
    return { questions: mine.length, work };
  };

  const options = useMemo<ChipOption[]>(
    () => board.graders.map((g) => ({ value: g.id, label: g.displayName, avatar: <RoundAvatar src={g.photo} name={g.displayName} size={20} /> })),
    [board.graders],
  );

  // 문제마다 n명: 배점이 큰 문제부터, 지금까지 맡은 배점 합이 가장 적은 사람에게 준다.
  function autoAssign() {
    const n = Math.max(1, Math.min(Number(perQuestion) || 1, board.graders.length));
    const weight = new Map(board.graders.map((g) => [g.id, 0]));
    const next: Record<string, string[]> = {};
    for (const c of [...criteria].sort((a, b) => b.max - a.max)) {
      const pick = [...weight.entries()].sort((a, b) => a[1] - b[1] || (name.get(a[0]) ?? "").localeCompare(name.get(b[0]) ?? "", "ko")).slice(0, n).map(([id]) => id);
      pick.forEach((id) => weight.set(id, (weight.get(id) ?? 0) + c.max));
      next[c.id] = pick;
    }
    setDraft(next);
  }

  async function save() {
    setSaving(true);
    try {
      await saveRecruitAssignments(draft, token);
      toast.success("문제별 채점자 배정을 저장했습니다.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "배정을 저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }

  if (!criteria.length) return <p className="recruit-sub">설정 탭에서 서류 평가 항목을 먼저 정하세요.</p>;
  if (!board.graders.length) return <p className="recruit-sub">배정할 HR 팀장·팀원이 없어요. 어드민에서 직책을 먼저 지정하세요.</p>;
  return (
    <div className="assign">
      <AiPanel board={board} token={token} onSaved={onSaved} />
      <div className="assign__head">
        <label className="assign__auto">
          문제당
          <Input type="text" inputMode="numeric" value={perQuestion} onChange={(e) => setPerQuestion(e.target.value.replace(/[^0-9]/g, ""))} />
          명
          <Button onClick={autoAssign}>자동 배정</Button>
        </label>
        <Button type="primary" onClick={save} disabled={saving || !changed}>
          {saving ? "저장 중…" : "저장"}
        </Button>
      </div>
      <ul className="assign__load">
        {board.graders.map((g) => {
          const l = load(g.id);
          return (
            <li key={g.id}>
              <RoundAvatar src={g.photo} name={g.displayName} size={22} />
              <strong>{g.displayName}</strong> <span className="recruit-sub">{l.questions}문제 · {l.work}칸</span>
            </li>
          );
        })}
      </ul>
      <table className="recruit-list assign__table">
        <thead>
          <tr>
            <th>문제</th>
            <th>채점자</th>
            <th>진행</th>
          </tr>
        </thead>
        <tbody>
          {criteria.map((c) => {
            const targets = board.applicants.filter((r) => appliesTo(c, r));
            const done = targets.filter((r) => (r.documentCounts[c.id] ?? 0) >= Math.max(1, (draft[c.id] ?? []).length)).length;
            return (
              <tr key={c.id}>
                <td>
                  {pathOf(c) && <div className="recruit-sub">{pathOf(c)}</div>}
                  <div className="recruit-name">{c.name}</div>
                  <div className="recruit-sub">
                    {c.track ?? "공통"} · {c.max}점 · 지원자 {targets.length}명
                  </div>
                </td>
                <td className="assign__pick">
                  <ChipPicker
                    options={options}
                    value={draft[c.id] ?? []}
                    onChange={(ids) => setDraft({ ...draft, [c.id]: ids })}
                    placeholder={(draft[c.id] ?? []).length ? "추가" : "배정 없음"}
                    emptyText="HR 팀장·팀원 중에서 고르세요"
                  />
                </td>
                <td className="recruit-sub">
                  {done}/{targets.length}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const DEFAULT_MODEL = "default"; // Select는 빈 값을 못 쓴다
const AI_MODELS = [
  { value: "", label: "대협봇과 같은 모델" },
  { value: "gemini-3.5-flash", label: "gemini-3.5-flash" },
];

/** 서류 AI 가채점 시작·현황(HR 팀장·관리자). 결과는 채점자 화면에 "AI 점수 + 근거"로 뜨고 승인해야 점수가 된다. */
function AiPanel({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const rows = board.applicants.filter((a) => a.decision !== "서류 불합격");
  const count = (s: string | null) => rows.filter((r) => (r.ai?.status ?? null) === s).length;
  const [busy, setBusy] = useState(false);
  const queued = count("queued");
  // 도는 중이면 10초마다 새로 읽는다
  useEffect(() => {
    if (!queued) return;
    const t = setInterval(onSaved, 10_000);
    return () => clearInterval(t);
  }, [queued, onSaved]);
  async function start(force: boolean) {
    setBusy(true);
    try {
      const r = await startRecruitAiGrading({ force }, token);
      toast.success(r.queued ? `${r.queued}명 가채점을 시작했습니다.` : "새로 가채점할 지원자가 없습니다.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "가채점을 시작하지 못했습니다."));
    } finally {
      setBusy(false);
    }
  }
  const failed = rows.filter((r) => r.ai?.status === "failed");
  return (
    <section className="ai-panel">
      <div className="ai-panel__head">
        <strong>AI 가채점</strong>
        <span className="recruit-sub">
          완료 {count("done")} · 진행 중 {queued} · 실패 {failed.length} · 안 함 {count(null)} / {rows.length}명
        </span>
        <span className="ai-panel__actions">
          <Select
            value={board.setting.aiModel || DEFAULT_MODEL}
            onValueChange={async (v) => {
              try {
                await saveRecruitAiModel(v === DEFAULT_MODEL ? "" : v, token);
                onSaved();
              } catch (err) {
                toast.error(errorText(err, "모델을 바꾸지 못했습니다."));
              }
            }}
          >
            <SelectTrigger aria-label="가채점 모델">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AI_MODELS.map((m) => (
                <SelectItem key={m.label} value={m.value || DEFAULT_MODEL}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="primary" onClick={() => void start(false)} disabled={busy}>
            새로 가채점
          </Button>
          <Button onClick={() => void start(true)} disabled={busy}>
            모두 다시
          </Button>
        </span>
      </div>
      {failed.length > 0 && (
        <ul className="ai-panel__fails">
          {failed.map((r) => (
            <li key={r.id}>
              {r.name}: {r.ai?.error}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
