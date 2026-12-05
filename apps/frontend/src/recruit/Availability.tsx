import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppButton as Button } from "@/components/ui/app-button";
import { PersonSelect, type PersonOption } from "@/components/ui/person-select";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiClientError,
  saveRecruitAvailability,
  saveRecruitPoolEntry,
  type RecruitBoard,
  type RecruitDay,
  type RecruitRole,
} from "../hr/lib/api";
import { dayBlocks, dayLabel, hmOf, ROLES } from "./schedule";

// 가능 시간: 30분 칸을 눌러(끌어서 여러 칸) 칠한다.
//  - 면접관(학회원 누구나): 자기 "안 되는 시간"을 칠한다(19기 엑셀의 x와 같다). HR 팀장은 다른 사람 것과 역할도 고친다.
//  - 지원자(HR 팀장): "되는 시간"을 칠하거나, 구글폼 응답을 붙여 넣어 한 번에 채운다.

const errorText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

/** 날짜(열) × 30분(행) 칠하기 표. 누른 채로 끌면 같은 상태로 칠한다. */
export function BlockGrid({ days, marked, onChange, tone }: { days: RecruitDay[]; marked: Set<string>; onChange: (next: Set<string>) => void; tone: "no" | "yes" }) {
  const paint = useRef<boolean | null>(null);
  const rows = useMemo(() => {
    const all = new Set(days.flatMap((d) => dayBlocks(d).map(hmOf)));
    return [...all].sort();
  }, [days]);
  const set = (key: string, on: boolean) => {
    const next = new Set(marked);
    if (on) next.add(key);
    else next.delete(key);
    onChange(next);
  };
  return (
    <div className="bg" onMouseLeave={() => (paint.current = null)} onMouseUp={() => (paint.current = null)}>
      <table className="bg__table">
        <thead>
          <tr>
            <th />
            {days.map((d) => (
              <th key={d.date}>{dayLabel(d.date)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((hm) => (
            <tr key={hm}>
              <th className="bg__time">{hm}</th>
              {days.map((d) => {
                const key = `${d.date}T${hm}`;
                const inside = dayBlocks(d).includes(key);
                const on = marked.has(key);
                return (
                  <td
                    key={key}
                    className={`bg__cell${inside ? "" : " is-closed"}${on ? ` is-${tone}` : ""}`}
                    onMouseDown={() => {
                      if (!inside) return;
                      paint.current = !on;
                      set(key, !on);
                    }}
                    onMouseEnter={() => inside && paint.current !== null && on !== paint.current && set(key, paint.current)}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AvailabilityPane({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const lead = board.canEditSettings;
  const days = board.setting.interviewDays;
  const [who, setWho] = useState<"interviewer" | "applicant">("interviewer");
  if (!days.length) return <p className="recruit-sub">HR 팀장이 "일정" 탭에서 면접 날짜를 먼저 정해야 합니다.</p>;
  return (
    <div className="av">
      {lead && (
        <SegmentedTabs indicator="recruit-availability-who" className="recruit-views">
          {(
            [
              ["interviewer", "면접관"],
              ["applicant", "지원자"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={who === v} className="recruit-review__tab" onClick={() => setWho(v)}>
              {label}
            </button>
          ))}
        </SegmentedTabs>
      )}
      {who === "interviewer" ? <InterviewerAvailability board={board} token={token} onSaved={onSaved} /> : <ApplicantAvailability board={board} token={token} onSaved={onSaved} />}
    </div>
  );
}

function InterviewerAvailability({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const lead = board.canEditSettings;
  const [memberId, setMemberId] = useState(board.me);
  const entry = board.setting.interviewerPool[memberId] ?? {};
  const [marked, setMarked] = useState<Set<string>>(new Set(entry.unavailable ?? []));
  const [roles, setRoles] = useState<RecruitRole[]>(entry.roles ?? []);
  const [saving, setSaving] = useState(false);
  const pick = (id: string | null) => {
    if (!id) return;
    setMemberId(id);
    setMarked(new Set(board.setting.interviewerPool[id]?.unavailable ?? []));
    setRoles(board.setting.interviewerPool[id]?.roles ?? []);
  };
  const people: PersonOption[] = board.interviewers.map((m) => ({
    id: m.id,
    name: m.displayName,
    photo: m.photo,
    hint: board.setting.interviewerPool[m.id] ? `${(board.setting.interviewerPool[m.id]!.roles ?? []).map((r) => ROLES.find((x) => x.key === r)?.label).join("·") || "역할 없음"}` : undefined,
  }));
  async function save() {
    setSaving(true);
    try {
      await saveRecruitPoolEntry(memberId, { unavailable: [...marked], ...(lead ? { roles } : {}) }, token);
      toast.success("가능 시간을 저장했습니다.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  }
  const isMe = memberId === board.me;
  return (
    <div className="av__body">
      <div className="av__head">
        {lead ? (
          <div className="av__who">
            <PersonSelect people={people} value={memberId} onChange={pick} placeholder="면접관 고르기" />
          </div>
        ) : (
          <strong>내 가능 시간</strong>
        )}
        <Button type="primary" onClick={save} disabled={saving || (!lead && !isMe)}>
          저장
        </Button>
      </div>
      {lead && (
        <div className="av__roles">
          <span>맡을 수 있는 역할</span>
          {ROLES.map((r) => (
            <button
              key={r.key}
              type="button"
              className="assign__chip"
              aria-pressed={roles.includes(r.key)}
              onClick={() => setRoles(roles.includes(r.key) ? roles.filter((x) => x !== r.key) : [...roles, r.key])}
            >
              {r.label}
            </button>
          ))}
          <span className="recruit-sub">아무에게도 역할을 안 정하면 자동 배정은 모두를 모든 역할 후보로 봅니다. 역할을 정한 사람만 면접관 후보가 됩니다.</span>
        </div>
      )}
      <p className="recruit-sub">
        <span className="bg__legend is-no" /> 안 되는 시간을 눌러(끌어서 여러 칸) 칠하세요. 칠하지 않은 칸은 가능으로 봅니다.
      </p>
      <BlockGrid days={board.setting.interviewDays} marked={marked} onChange={setMarked} tone="no" />
    </div>
  );
}

function ApplicantAvailability({ board, token, onSaved }: { board: RecruitBoard; token: string; onSaved: () => void }) {
  const applicants = board.applicants;
  const [id, setId] = useState(applicants[0]?.id);
  const row = applicants.find((a) => a.id === id);
  const [marked, setMarked] = useState<Set<string>>(new Set(row?.availability ?? []));
  const [paste, setPaste] = useState("");
  const [preview, setPreview] = useState<ReturnType<typeof parsePaste>>();
  const pick = (next: string | null) => {
    if (!next) return;
    setId(next);
    setMarked(new Set(applicants.find((a) => a.id === next)?.availability ?? []));
  };
  async function save(items: Parameters<typeof saveRecruitAvailability>[0], message: string) {
    try {
      await saveRecruitAvailability(items, token);
      toast.success(message);
      onSaved();
    } catch (e) {
      toast.error(errorText(e, "저장하지 못했습니다."));
    }
  }
  const options: PersonOption[] = applicants.map((a) => ({ id: a.id, name: a.name, hint: `${a.track ?? "?"} · ${a.availability ? `${a.availability.length}칸` : "모름"}` }));
  return (
    <div className="av__body">
      <section className="av__paste">
        <strong>구글폼 응답 붙여 넣기</strong>
        <p className="recruit-sub">
          응답 시트에서 줄을 복사해 붙여 넣으세요. 줄마다 이름이나 이메일로 지원자를 찾고, "9/5(토) 10:00~13:00"처럼 적힌 날짜·시간 범위를 가능 시간으로,
          면접관 이름이 보이면 아는 사이로 넣습니다.
        </p>
        <Textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"김주형\tcsjay@snu.ac.kr\t9/5(토) 10:00~13:00, 9/6(일) 14:00~18:00\t한태영"} rows={4} />
        <div className="av__paste-actions">
          <Button onClick={() => setPreview(parsePaste(paste, board))} disabled={!paste.trim()}>
            읽어 보기
          </Button>
          {preview && (
            <Button
              type="primary"
              disabled={!preview.items.length}
              onClick={() =>
                void save(
                  preview.items.map((i) => ({ applicantId: i.applicantId, availability: i.availability, ...(i.excluded.length ? { excluded: i.excluded } : {}) })),
                  `${preview.items.length}명의 가능 시간을 넣었습니다.`,
                ).then(() => (setPreview(undefined), setPaste("")))
              }
            >
              {preview.items.length}명 넣기
            </Button>
          )}
        </div>
        {preview && (
          <ul className="av__preview">
            {preview.items.map((i) => (
              <li key={i.applicantId}>
                <strong>{applicants.find((a) => a.id === i.applicantId)?.name}</strong> 가능 {i.availability.length}칸
                {i.excluded.length > 0 && <> · 아는 사이 {i.excluded.map((m) => board.interviewers.find((x) => x.id === m)?.displayName).join(", ")}</>}
              </li>
            ))}
            {preview.unmatched.map((line, k) => (
              <li key={`u${k}`} className="ib-auto__fail">
                못 찾음: {line.slice(0, 80)}
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="av__head">
        <div className="av__who">
          <PersonSelect people={options} value={id ?? null} onChange={pick} placeholder="지원자 고르기" />
        </div>
        <span className="av__head-actions">
          <Button onClick={() => row && void save([{ applicantId: row.id, availability: null }], "모름(아무 때나)으로 돌렸습니다.")} disabled={!row}>
            모름으로
          </Button>
          <Button type="primary" onClick={() => row && void save([{ applicantId: row.id, availability: [...marked] }], `${row.name}님 가능 시간을 저장했습니다.`)} disabled={!row}>
            저장
          </Button>
        </span>
      </div>
      <p className="recruit-sub">
        <span className="bg__legend is-yes" /> 되는 시간을 칠하세요. 아무것도 안 칠하고 "모름"이면 자동 배정은 아무 때나 넣습니다.
      </p>
      <BlockGrid days={board.setting.interviewDays} marked={marked} onChange={setMarked} tone="yes" />
    </div>
  );
}

/** 구글폼 응답 줄 → 지원자별 가능 블록·아는 면접관. 날짜는 면접 날(월/일)로 맞춘다. */
export function parsePaste(text: string, board: RecruitBoard) {
  const days = board.setting.interviewDays;
  const byMd = new Map(days.map((d) => [`${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))}`, d]));
  const items: { applicantId: string; availability: string[]; excluded: string[] }[] = [];
  const unmatched: string[] = [];
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
    const lower = line.toLowerCase();
    const who = board.applicants.find((a) => lower.includes(a.email.toLowerCase())) ?? board.applicants.find((a) => line.includes(a.name));
    if (!who) {
      unmatched.push(line);
      continue;
    }
    const blocks = new Set<string>();
    // "9/5(토) 10:00~13:00, 14:00~16:00 9/6 ..." — 날짜가 나오면 그 뒤 시간 범위는 그 날
    const re = /(\d{1,2})\s*[/.월]\s*(\d{1,2})\s*일?|(\d{1,2}):(\d{2})\s*[-~–]\s*(\d{1,2}):(\d{2})/g;
    let day: RecruitDay | undefined;
    for (const m of line.matchAll(re)) {
      if (m[1]) {
        day = byMd.get(`${Number(m[1])}/${Number(m[2])}`);
        continue;
      }
      if (!day) continue;
      const from = Number(m[3]) * 60 + Number(m[4]);
      const to = Number(m[5]) * 60 + Number(m[6]);
      for (const key of dayBlocks(day)) {
        const t = Number(key.slice(11, 13)) * 60 + Number(key.slice(14, 16));
        if (t >= from && t + 30 <= to) blocks.add(key);
      }
    }
    const excluded = board.interviewers.filter((m) => m.displayName !== who.name && line.includes(m.displayName)).map((m) => m.id);
    items.push({ applicantId: who.id, availability: [...blocks].sort(), excluded });
  }
  return { items, unmatched };
}
