import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarPlusIcon, PlusIcon, SparklesIcon, Trash2Icon, XIcon } from "lucide-react";
import { AppButton as Button } from "@/components/ui/app-button";
import { Input } from "@/components/ui/input";
import { PersonName, RoundAvatar } from "@/components/ui/person-avatar";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChipPicker, type ChipOption } from "@/projects/components/ChipPicker";
import {
  ApiClientError,
  autoRecruitInterviews,
  saveRecruitAvailability,
  saveRecruitInterview,
  saveRecruitPlan,
  type RecruitApplicantRow,
  type RecruitAutoResult,
  type RecruitBoard,
  type RecruitDay,
  type RecruitRole,
} from "../hr/lib/api";
import { addMin, blocksOf, BLOCK_MIN, dayBlocks, dayLabel, hmOf, isoOfKey, issuesOf, panelOf, ROLES, SLOT_MIN, startOf, toMin } from "./schedule";

// 면접 일정(캘린더 Day view): 면접 날(보통 3~4일)을 나란히 두고, 날마다 DA 면접실·DS 면접실 두 줄.
// 지원자 카드(90분 = 문제풀이 25 → 면접 50 → 정리 15)를 위 "미배정"에서 끌어다 놓거나 옮긴다(HR 팀장·관리자).
// 카드를 누르면 면접관 4명·아는 사이를 고른다. 겹침·불가 시간·지인은 카드를 빨갛게 한다. "자동 배정"은 빈 것만 채운다.

const ROW_PX = 32; // 30분 한 칸 높이
const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const TRACKS = ["DA", "DS"] as const;

export function InterviewBoard({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const editable = board.canEditSettings;
  const days = board.setting.interviewDays;
  const pool = board.setting.interviewerPool;
  const people = useMemo(() => new Map(board.interviewers.map((m) => [m.id, m])), [board.interviewers]);
  const name = (id: string) => people.get(id)?.displayName ?? "?";
  const rows = board.applicants.filter((a) => a.decision !== "서류 불합격");
  const [dragging, setDragging] = useState<RecruitApplicantRow>();
  const [openId, setOpenId] = useState<string>();
  const [onlyMine, setOnlyMine] = useState(false);
  const [auto, setAuto] = useState<RecruitAutoResult>();
  const [busy, setBusy] = useState(false);
  const open = rows.find((r) => r.id === openId);

  // 모든 날을 같은 시각 축으로(가장 이른 시작 ~ 가장 늦은 끝)
  const axis = useMemo(() => {
    if (!days.length) return [];
    const from = Math.min(...days.map((d) => toMin(`2000-01-01T${d.from}`)));
    const to = Math.max(...days.map((d) => toMin(`2000-01-01T${d.to}`)));
    const out: string[] = [];
    for (let t = from; t < to; t += BLOCK_MIN) out.push(new Date(t * 60000).toISOString().slice(11, 16));
    return out;
  }, [days]);

  const scheduled = rows.filter((r) => startOf(r));
  const tray = rows.filter((r) => !startOf(r));
  const mine = (r: RecruitApplicantRow) => panelOf(r).some((p) => p.id === board.me);

  async function move(row: RecruitApplicantRow, start: string | null) {
    try {
      await saveRecruitInterview(
        row.id,
        {
          startsAt: start ? isoOfKey(start) : null,
          lead: row.schedule?.leadId ?? null,
          da: row.schedule?.daId ?? null,
          ds: row.schedule?.dsId ?? null,
          staff: row.schedule?.staffId ?? null,
        },
        token,
      );
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "일정을 옮기지 못했습니다."));
    }
  }

  function drop(day: RecruitDay, track: "DA" | "DS", hm: string) {
    const row = dragging;
    setDragging(undefined);
    if (!row) return;
    if (row.track && row.track !== track) return void toast.error(`${row.name}님은 ${row.track} 지원자라 ${track} 면접실에 넣을 수 없습니다.`);
    const start = `${day.date}T${hm}`;
    if (toMin(addMin(start, SLOT_MIN)) > toMin(`${day.date}T${day.to}`)) return void toast.error("그 날 면접 시간대를 넘어갑니다.");
    void move(row, start);
  }

  // 끄는 중인 지원자가 되는 칸(지원자 가능 시간 안)
  const okFor = (row: RecruitApplicantRow | undefined, start: string) =>
    !!row && (!row.availability || blocksOf(start).every((b) => row.availability!.includes(b)));

  async function runAuto(apply: boolean) {
    setBusy(true);
    try {
      const result = await autoRecruitInterviews(apply, token);
      if (apply) {
        toast.success(`${result.assigned.length}명을 배정했습니다.`);
        setAuto(undefined);
        onSaved();
      } else setAuto(result);
    } catch (e) {
      toast.error(errorText(e, "자동 배정을 하지 못했습니다."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ib">
      {editable && <PlanEditor days={days} token={token} onSaved={onSaved} />}
      <div className="ib__bar">
        <span className="recruit-sub">
          블록 = 90분(옅은 칸 문제풀이 25 → 진한 칸 면접 50 → 옅은 칸 정리 15). {editable ? "끌어서 옮기고, 눌러서 면접관을 고릅니다. " : ""}
          면접실·면접관이 겹치는 일정은 저장되지 않고, ⚠는 불가 시간·지인·지원자 시간 밖입니다.
        </span>
        <span className="ib__bar-actions">
          <label className="tt__mine">
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> 내 면접만
          </label>
          {editable && (
            <Button type="primary" onClick={() => void runAuto(false)} disabled={busy || !days.length}>
              <SparklesIcon className="size-4" aria-hidden /> 자동 배정
            </Button>
          )}
        </span>
      </div>

      {editable && (
        <div
          className={`ib__tray${dragging ? " is-target" : ""}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            const row = dragging;
            setDragging(undefined);
            if (row && startOf(row)) void move(row, null);
          }}
        >
          <span className="ib__tray-label">미배정 {tray.length}명</span>
          {tray.map((r) => (
            <Card key={r.id} row={r} draggable onDrag={setDragging} onOpen={() => setOpenId(r.id)} people={people} compact />
          ))}
          {!tray.length && <span className="recruit-sub">모두 배정했습니다. 카드를 여기로 끌면 일정에서 뺍니다.</span>}
        </div>
      )}

      {!days.length ? (
        <p className="recruit-sub">{editable ? "위에서 면접 날짜와 시간대를 먼저 정하세요." : "HR 팀장이 아직 면접 날짜를 정하지 않았습니다."}</p>
      ) : (
        <div className="ib__scroll">
          <div className="ib__grid" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(260px, 1fr))` }}>
            <div className="ib__corner" />
            {days.map((d) => (
              <div key={d.date} className="ib__dayhead">
                <strong>{dayLabel(d.date)}</strong>
                <span className="recruit-sub">
                  {d.from}~{d.to}
                </span>
                <div className="ib__lanes-head">
                  {TRACKS.map((t) => (
                    <span key={t}>{t} 면접실</span>
                  ))}
                </div>
              </div>
            ))}
            <div className="ib__times">
              {axis.map((hm) => (
                <div key={hm} className="ib__time" style={{ height: ROW_PX }}>
                  {hm.endsWith(":00") ? hm : ""}
                </div>
              ))}
            </div>
            {days.map((d) => {
              const open = new Set(dayBlocks(d).map(hmOf));
              return (
                <div key={d.date} className="ib__day">
                  {TRACKS.map((track) => (
                    <div key={track} className="ib__lane" style={{ height: axis.length * ROW_PX }}>
                      {axis.map((hm) => {
                        const start = `${d.date}T${hm}`;
                        return (
                          <div
                            key={hm}
                            className={`ib__cell${open.has(hm) ? "" : " is-closed"}${dragging && open.has(hm) && dragging.track === track && okFor(dragging, start) ? " is-ok" : ""}`}
                            style={{ height: ROW_PX }}
                            onDragOver={(e) => editable && open.has(hm) && e.preventDefault()}
                            onDrop={() => drop(d, track, hm)}
                          />
                        );
                      })}
                      {scheduled
                        .filter((r) => startOf(r)!.startsWith(d.date) && (r.track ?? "DA") === track)
                        .map((r) => {
                          const top = ((toMin(startOf(r)!) - toMin(`${d.date}T${axis[0]}`)) / BLOCK_MIN) * ROW_PX;
                          const issues = issuesOf(r, scheduled, pool, name);
                          return (
                            <div key={r.id} className="ib__placed" style={{ top, height: (SLOT_MIN / BLOCK_MIN) * ROW_PX - 2 }}>
                              <Card
                                row={r}
                                draggable={editable}
                                onDrag={setDragging}
                                onOpen={() => setOpenId(r.id)}
                                people={people}
                                issues={issues}
                                dim={onlyMine && !mine(r)}
                                mine={mine(r)}
                              />
                            </div>
                          );
                        })}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Sheet open={!!open} onOpenChange={(next) => !next && setOpenId(undefined)}>
        <SheetContent side="right" className="ib-sheet" aria-describedby={undefined}>
          {open && (
            <CardDetail
              key={open.id}
              row={open}
              all={scheduled}
              board={board}
              token={token}
              editable={editable}
              onSaved={onSaved}
              onClose={() => setOpenId(undefined)}
            />
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={!!auto} onOpenChange={(next) => !next && setAuto(undefined)}>
        <DialogContent className="ib-auto">
          <DialogHeader>
            <DialogTitle>자동 배정 미리 보기</DialogTitle>
          </DialogHeader>
          {auto && (
            <>
              <p className="recruit-sub">
                이미 정한 일정·면접관은 그대로 두고 빈 곳만 채웁니다. 가능한 시간이 좁은 지원자부터, 면접을 적게 맡은 사람부터 넣습니다.
              </p>
              <ul className="ib-auto__list">
                {auto.assigned.map((a) => {
                  const r = rows.find((x) => x.id === a.id);
                  return (
                    <li key={a.id}>
                      <strong>{r?.name}</strong> <span className="recruit-badge recruit-badge--track">{r?.track}</span>{" "}
                      <span className="recruit-sub">
                        {dayLabel(a.start.slice(0, 10))} {hmOf(a.start)}
                      </span>{" "}
                      <span className="ib-auto__panel">
                        {ROLES.map((role) => (
                          <span key={role.key} title={role.label}>
                            {role.label} {name(a.panel[role.key])}
                          </span>
                        ))}
                      </span>
                    </li>
                  );
                })}
                {auto.failed.map((f) => (
                  <li key={f.id} className="ib-auto__fail">
                    <strong>{rows.find((x) => x.id === f.id)?.name}</strong> <span>{f.reason}</span>
                  </li>
                ))}
                {!auto.assigned.length && !auto.failed.length && <li className="recruit-sub">채울 빈 곳이 없습니다.</li>}
              </ul>
              <Button type="primary" onClick={() => void runAuto(true)} disabled={busy || !auto.assigned.length}>
                {auto.assigned.length}명 배정하기
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Card({
  row,
  draggable,
  onDrag,
  onOpen,
  people,
  issues = [],
  dim,
  mine,
  compact,
}: {
  row: RecruitApplicantRow;
  draggable?: boolean;
  onDrag: (row: RecruitApplicantRow | undefined) => void;
  onOpen: () => void;
  people: Map<string, { displayName: string; photo: string | null }>;
  issues?: string[];
  dim?: boolean;
  mine?: boolean;
  compact?: boolean;
}) {
  const start = startOf(row);
  return (
    <button
      type="button"
      className={`ib-card is-${(row.track ?? "na").toLowerCase()}${dim ? " is-dim" : ""}${mine ? " is-mine" : ""}${compact ? " is-compact" : ""}`}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDrag(row);
      }}
      onDragEnd={() => setTimeout(() => onDrag(undefined), 0)}
      onClick={onOpen}
      title={issues.join("\n") || undefined}
    >
      <span className="ib-card__head">
        <strong>{row.name}</strong>
        <span className="recruit-badge recruit-badge--track">{row.track ?? "?"}</span>
        {start && <span className="recruit-sub" title={`${hmOf(start)}~${hmOf(addMin(start, SLOT_MIN))}`}>{hmOf(start)}</span>}
      </span>
      {!compact && (
        <span className="ib-card__panel">
          {panelOf(row).map(({ role, id }) => (
            <span key={role.key} className="ib-card__who" title={`${role.label}: ${id ? (people.get(id)?.displayName ?? "?") : "미정"}`}>
              <small>{role.label}</small>
              {id ? <RoundAvatar src={people.get(id)?.photo} name={people.get(id)?.displayName ?? "?"} size={18} /> : <span className="ib-card__empty" />}
            </span>
          ))}
        </span>
      )}
      {!compact && issues.length > 0 && (
        <span className="ib-card__issue">
          ⚠ {issues[0]}
          {issues.length > 1 ? ` 외 ${issues.length - 1}` : ""}
        </span>
      )}
    </button>
  );
}

/** 카드 상세: 면접관 4명·아는 사이·일정 빼기. 문제 있는 사람은 목록에 표시한다. */
function CardDetail({
  row,
  all,
  board,
  token,
  editable,
  onSaved,
  onClose,
}: {
  row: RecruitApplicantRow;
  all: RecruitApplicantRow[];
  board: RecruitBoard;
  token: string;
  editable: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const start = startOf(row);
  const pool = board.setting.interviewerPool;
  const name = (id: string) => board.interviewers.find((m) => m.id === id)?.displayName ?? "?";
  const issues = issuesOf(row, all, pool, name);
  // 사람마다 이 슬롯에서의 문제(불가·지인·겹침·역할 밖)를 hint로
  const hintFor = (id: string, role: RecruitRole) => {
    const notes: string[] = [];
    const roles = pool[id]?.roles;
    if (roles?.length && !roles.includes(role)) notes.push("역할 밖");
    if (start && blocksOf(start).some((b) => pool[id]?.unavailable?.includes(b))) notes.push("불가");
    if (row.excluded.includes(id)) notes.push("지인");
    if (start && all.some((o) => o.id !== row.id && startOf(o) && Math.abs(toMin(startOf(o)!) - toMin(start)) < 50 && panelOf(o).some((p) => p.id === id))) notes.push("겹침");
    return notes.join("·");
  };
  const options = (role: RecruitRole): PersonOption[] =>
    board.interviewers
      .map((m) => ({ id: m.id, name: m.displayName, photo: m.photo, hint: hintFor(m.id, role) || undefined }))
      // 같은 시간에 다른 면접에 들어간 사람은 고를 수 없게 뺀다
      .filter((p) => !p.hint?.includes("겹침") || p.id === row.schedule?.[ROLES.find((r) => r.key === role)!.field])
      .sort((a, b) => Number(!!a.hint) - Number(!!b.hint));

  async function setPanel(role: RecruitRole, id: string | null) {
    const panel = Object.fromEntries(ROLES.map((r) => [r.key, row.schedule?.[r.field] ?? null])) as Record<RecruitRole, string | null>;
    panel[role] = id;
    try {
      await saveRecruitInterview(row.id, { startsAt: row.schedule?.startsAt ?? null, ...panel }, token);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "면접관을 저장하지 못했습니다."));
    }
  }
  async function setExcluded(ids: string[]) {
    try {
      await saveRecruitAvailability([{ applicantId: row.id, excluded: ids }], token);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "저장하지 못했습니다."));
    }
  }
  const chipOptions: ChipOption[] = board.interviewers.map((m) => ({
    value: m.id,
    label: m.displayName,
    avatar: <RoundAvatar src={m.photo} name={m.displayName} size={20} />,
  }));

  return (
    <>
      <SheetHeader>
        <SheetTitle>
          {row.name} <span className="recruit-badge recruit-badge--track">{row.track ?? "?"}</span>
        </SheetTitle>
      </SheetHeader>
      <div className="ib-sheet__body">
        <p>
          {start ? (
            <>
              <strong>{dayLabel(start.slice(0, 10))}</strong> {hmOf(start)}~{hmOf(addMin(start, SLOT_MIN))} · {row.track} 면접실
              <br />
              <span className="recruit-sub">
                문제풀이 {hmOf(start)}~{hmOf(addMin(start, 25))} · 면접 {hmOf(addMin(start, 25))}~{hmOf(addMin(start, 75))} · 정리 {hmOf(addMin(start, 75))}~
                {hmOf(addMin(start, 90))}
              </span>
            </>
          ) : (
            <span className="recruit-sub">아직 일정이 없습니다. 미배정 카드를 시간표로 끌어 놓으세요.</span>
          )}
        </p>
        {issues.length > 0 && (
          <ul className="ib-sheet__issues">
            {issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        )}
        <h4>면접관</h4>
        {ROLES.map((role) => {
          const id = row.schedule?.[role.field] ?? null;
          return (
            <div key={role.key} className="ib-sheet__role">
              <span className="ib-sheet__role-label">{role.label}</span>
              {editable ? (
                <PersonSelect people={options(role.key)} value={id} onChange={(next) => void setPanel(role.key, next)} placeholder={`${role.label} 고르기`} />
              ) : id ? (
                <PersonName name={name(id)} photo={board.interviewers.find((m) => m.id === id)?.photo} />
              ) : (
                <span className="recruit-sub">미정</span>
              )}
            </div>
          );
        })}
        <h4>아는 사이 (면접관에서 뺌)</h4>
        {editable ? (
          <ChipPicker options={chipOptions} value={row.excluded} onChange={(ids) => void setExcluded(ids)} placeholder="지원자를 아는 학회원" />
        ) : (
          <span className="recruit-sub">{row.excluded.map(name).join(", ") || "없음"}</span>
        )}
        <a className="ib-sheet__score" href={`?tab=interview&iview=applicants&a=${row.id}`}>
          면접 채점 열기 →
        </a>
        <p className="recruit-sub">
          지원자 가능 시간: {row.availability ? `${row.availability.length}칸(30분)` : "모름(아무 때나)"} — "가능 시간" 탭에서 고칩니다.
        </p>
        {editable && start && (
          <Button
            onClick={async () => {
              await saveRecruitInterview(
                row.id,
                { startsAt: null, lead: row.schedule?.leadId ?? null, da: row.schedule?.daId ?? null, ds: row.schedule?.dsId ?? null, staff: row.schedule?.staffId ?? null },
                token,
              ).catch((e) => toast.error(errorText(e, "일정을 빼지 못했습니다.")));
              onSaved();
              onClose();
            }}
          >
            <XIcon className="size-4" aria-hidden /> 일정에서 빼기
          </Button>
        )}
      </div>
    </>
  );
}

/** 면접 날짜·시간대(최대 7일). */
function PlanEditor({ days, token, onSaved }: { days: RecruitDay[]; token: string; onSaved: () => void }) {
  const [draft, setDraft] = useState<RecruitDay[]>(days);
  const [open, setOpen] = useState(!days.length);
  const changed = JSON.stringify(draft) !== JSON.stringify(days);
  async function save() {
    try {
      await saveRecruitPlan(draft, token);
      toast.success("면접 날짜를 저장했습니다.");
      setOpen(false);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "면접 날짜를 저장하지 못했습니다."));
    }
  }
  if (!open)
    return (
      <div className="ib-plan is-closed">
        <span>
          면접 날짜:{" "}
          {days.map((d) => (
            <span key={d.date} className="ib-plan__chip">
              {dayLabel(d.date)} {d.from}~{d.to}
            </span>
          ))}
        </span>
        <Button type="text" onClick={() => setOpen(true)}>
          <CalendarPlusIcon className="size-4" aria-hidden /> 날짜 고치기
        </Button>
      </div>
    );
  return (
    <div className="ib-plan">
      <strong>면접 날짜·시간대</strong>
      {draft.map((d, i) => (
        <div key={i} className="ib-plan__row">
          <Input type="date" value={d.date} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
          <Input type="time" step={1800} value={d.from} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
          <span>~</span>
          <Input type="time" step={1800} value={d.to} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
          <Button type="text" aria-label="이 날 빼기" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
            <Trash2Icon className="size-4" aria-hidden />
          </Button>
        </div>
      ))}
      <div className="ib-plan__actions">
        <Button
          type="text"
          disabled={draft.length >= 7}
          onClick={() => {
            const last = draft[draft.length - 1];
            const next = last ? new Date(new Date(`${last.date}T12:00:00+09:00`).getTime() + 86400000).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
            setDraft([...draft, { date: next, from: last?.from ?? "10:00", to: last?.to ?? "22:00" }]);
          }}
        >
          <PlusIcon className="size-4" aria-hidden /> 날 추가
        </Button>
        {days.length > 0 && (
          <Button type="text" onClick={() => (setDraft(days), setOpen(false))}>
            취소
          </Button>
        )}
        <Button type="primary" onClick={save} disabled={!changed || draft.some((d) => !d.date || !d.from || !d.to || d.from >= d.to)}>
          저장
        </Button>
      </div>
    </div>
  );
}
