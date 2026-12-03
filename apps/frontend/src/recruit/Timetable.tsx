import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { PersonName } from "@/components/ui/person-avatar";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { ApiClientError, saveRecruitInterview, type RecruitApplicantRow, type RecruitBoard, type RecruitSchedule } from "../hr/lib/api";

// 면접 타임테이블: 지원자마다 90분 슬롯(문제풀이 25 → 면접 50 → 정리 15)과 면접관 Lead·DA·DS·Staff.
// HR 팀장·관리자는 여기서 바로 일시와 면접관을 정한다(바꾸면 바로 저장). 나머지는 읽기만, 내 면접을 강조한다.
// 같은 사람이 겹치는 시간에 두 번 들어가 있으면 빨갛게 표시한다.

const ROLES = [
  { key: "lead", field: "leadId", label: "Lead" },
  { key: "da", field: "daId", label: "DA" },
  { key: "ds", field: "dsId", label: "DS" },
  { key: "staff", field: "staffId", label: "Staff" },
] as const;
const PARTS = [
  { label: "문제풀이", minutes: 25 },
  { label: "면접", minutes: 50 },
  { label: "정리", minutes: 15 },
];
const SLOT_MIN = PARTS.reduce((sum, p) => sum + p.minutes, 0);
const TZ = "Asia/Seoul";

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const hm = (d: Date) => d.toLocaleTimeString("ko-KR", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
const range = (from: Date, minutes: number) => `${hm(from)}~${hm(new Date(from.getTime() + minutes * 60_000))}`;
const dayLabel = (d: Date) => d.toLocaleDateString("ko-KR", { timeZone: TZ, month: "numeric", day: "numeric", weekday: "short" });
/** 서울 시각 기준 YYYY-MM-DD, HH:MM (입력 칸 값) */
const ymd = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
const hhmm = (d: Date) => hm(d);

type Draft = { date: string; time: string; lead: string; da: string; ds: string; staff: string };
const toDraft = (s: RecruitSchedule | null): Draft => {
  const at = s?.startsAt ? new Date(s.startsAt) : null;
  return { date: at ? ymd(at) : "", time: at ? hhmm(at) : "", lead: s?.leadId ?? "", da: s?.daId ?? "", ds: s?.dsId ?? "", staff: s?.staffId ?? "" };
};

export function Timetable({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const editable = board.canEditSettings;
  const [onlyMine, setOnlyMine] = useState(false);
  const name = useMemo(() => new Map(board.interviewers.map((m) => [m.id, m.displayName])), [board.interviewers]);
  // 같은 이름이 둘이면 구분하려고 뒤에 id 일부를 붙인다
  const label = (id: string) => {
    const n = name.get(id) ?? "(알 수 없음)";
    return board.interviewers.filter((m) => m.displayName === n).length > 1 ? `${n} (${id.slice(-4)})` : n;
  };

  const rows = useMemo(() => {
    const at = (r: RecruitApplicantRow) => (r.schedule?.startsAt ? new Date(r.schedule.startsAt).getTime() : Infinity);
    return [...board.applicants].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name, "ko"));
  }, [board.applicants]);

  // 겹침: 같은 면접관이 시간이 겹치는 두 슬롯에, 또는 한 슬롯에 두 역할로
  const clashes = useMemo(() => {
    const out = new Set<string>(); // `${applicantId}:${role}`
    const slots = rows
      .filter((r) => r.schedule?.startsAt)
      .map((r) => ({ r, from: new Date(r.schedule!.startsAt!).getTime() }));
    for (const a of slots)
      for (const role of ROLES) {
        const id = a.r.schedule![role.field];
        if (!id) continue;
        for (const b of slots)
          for (const other of ROLES) {
            if (a.r.id === b.r.id && role.key === other.key) continue;
            if (b.r.schedule![other.field] !== id) continue;
            if (Math.abs(a.from - b.from) < SLOT_MIN * 60_000) out.add(`${a.r.id}:${role.key}`);
          }
      }
    return out;
  }, [rows]);

  const mine = (r: RecruitApplicantRow) => ROLES.some((role) => r.schedule?.[role.field] === board.me);
  const shown = onlyMine ? rows.filter(mine) : rows;
  const load = (id: string) => rows.filter((r) => ROLES.some((role) => r.schedule?.[role.field] === id)).length;

  return (
    <div className="tt">
      <div className="tt__head">
        <p className="recruit-sub">
          슬롯 {SLOT_MIN}분 = {PARTS.map((p) => `${p.label} ${p.minutes}분`).join(" → ")}. {editable ? "바꾸면 바로 저장합니다. " : ""}
          빨간 칸은 같은 면접관의 시간이 겹치는 곳입니다.
        </p>
        <label className="tt__mine">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> 내 면접만
        </label>
      </div>
      <div className="tt__scroll">
        <table className="tt__table">
          <thead>
            <tr>
              <th>지원자</th>
              <th>일자</th>
              <th>전형</th>
              <th>면접실</th>
              <th>{SLOT_MIN}분 슬롯</th>
              {PARTS.map((p) => (
                <th key={p.label}>
                  {p.label} {p.minutes}분
                </th>
              ))}
              {ROLES.map((r) => (
                <th key={r.key}>
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <Row
                key={row.id}
                row={row}
                editable={editable}
                token={token}
                interviewers={board.interviewers}
                label={label}
                me={board.me}
                clash={(role) => clashes.has(`${row.id}:${role}`)}
                onSaved={onSaved}
              />
            ))}
          </tbody>
        </table>
      </div>
      {editable && (
        <p className="recruit-sub">
          면접관별 횟수:{" "}
          {board.interviewers
            .map((m) => [m, load(m.id)] as const)
            .filter(([, n]) => n > 0)
            .sort((a, b) => b[1] - a[1])
            .map(([m, n]) => `${label(m.id)} ${n}`)
            .join(" · ") || "아직 없음"}
        </p>
      )}
    </div>
  );
}

function Row({
  row,
  editable,
  token,
  interviewers,
  label,
  me,
  clash,
  onSaved,
}: {
  row: RecruitApplicantRow;
  editable: boolean;
  token: string;
  interviewers: RecruitBoard["interviewers"];
  label: (id: string) => string;
  me: string;
  clash: (role: string) => boolean;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(row.schedule));
  const people: PersonOption[] = interviewers.map((m) => ({ id: m.id, name: label(m.id), photo: m.photo }));
  const photo = (id: string) => interviewers.find((m) => m.id === id)?.photo ?? null;
  const at = row.schedule?.startsAt ? new Date(row.schedule.startsAt) : null;

  async function save(next: Draft) {
    setDraft(next);
    // 날짜·시각은 둘 다 있어야 저장(하나만 고친 중이면 기다린다)
    if (!!next.date !== !!next.time) return;
    try {
      await saveRecruitInterview(
        row.id,
        {
          startsAt: next.date && next.time ? new Date(`${next.date}T${next.time}:00+09:00`).toISOString() : null,
          lead: next.lead || null,
          da: next.da || null,
          ds: next.ds || null,
          staff: next.staff || null,
        },
        token,
      );
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "면접 일정을 저장하지 못했습니다."));
    }
  }

  let t = at?.getTime() ?? 0;
  const parts = PARTS.map((p) => {
    const from = new Date(t);
    t += p.minutes * 60_000;
    return at ? range(from, p.minutes) : "–";
  });

  return (
    <tr className={ROLES.some((r) => row.schedule?.[r.field] === me) ? "tt__row--mine" : undefined}>
      <td className="tt__name">{row.name}</td>
      <td>
        {editable ? (
          <Input type="date" value={draft.date} onChange={(e) => void save({ ...draft, date: e.target.value })} aria-label={`${row.name} 면접 날짜`} />
        ) : at ? (
          dayLabel(at)
        ) : (
          "–"
        )}
      </td>
      <td>{row.track ?? "?"}</td>
      <td>{row.track ? `${row.track} 면접실` : "–"}</td>
      <td>
        {editable ? (
          <Input type="time" step={1800} value={draft.time} onChange={(e) => void save({ ...draft, time: e.target.value })} aria-label={`${row.name} 면접 시작`} />
        ) : at ? (
          range(at, SLOT_MIN)
        ) : (
          "–"
        )}
      </td>
      {parts.map((p, i) => (
        <td key={i} className="recruit-sub">
          {p}
        </td>
      ))}
      {ROLES.map((role) => {
        const id = draft[role.key];
        return (
          <td key={role.key} className={`tt__who${clash(role.key) ? " tt__who--clash" : ""}${id === me ? " tt__who--me" : ""}`} title={clash(role.key) ? "같은 시간에 다른 면접이 있습니다" : undefined}>
            {editable ? (
              <PersonSelect people={people} value={id || null} onChange={(next) => void save({ ...draft, [role.key]: next ?? "" })} placeholder={role.label} />
            ) : id ? (
              <PersonName name={label(id)} photo={photo(id)} />
            ) : (
              "–"
            )}
          </td>
        );
      })}
    </tr>
  );
}
