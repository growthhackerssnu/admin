import type { RecruitApplicantRow, RecruitDay, RecruitRole } from "../hr/lib/api";

// 면접 일정 계산(백엔드 recruitSchedule.ts와 같은 규칙). 시각은 서울 시각 "2026-09-05T10:30" 문자열.
export const ROLES: { key: RecruitRole; field: "leadId" | "daId" | "dsId" | "staffId"; label: string }[] = [
  { key: "lead", field: "leadId", label: "Lead" },
  { key: "da", field: "daId", label: "DA" },
  { key: "ds", field: "dsId", label: "DS" },
  { key: "staff", field: "staffId", label: "Staff" },
];
export const SLOT_MIN = 90;
export const BLOCK_MIN = 30;

export const toMin = (key: string) => {
  const [d, t] = key.split("T");
  const [y, m, day] = d!.split("-").map(Number);
  const [h, mi] = t!.split(":").map(Number);
  return Date.UTC(y!, m! - 1, day!, h!, mi!) / 60000;
};
export const toKey = (min: number) => new Date(min * 60000).toISOString().slice(0, 16);
export const hmOf = (key: string) => key.slice(11, 16);
export const addMin = (key: string, n: number) => toKey(toMin(key) + n);
export const blocksOf = (start: string) => [0, 1, 2].map((i) => addMin(start, i * BLOCK_MIN));
export const keyOfDate = (iso: string) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16).replace(" ", "T");
export const isoOfKey = (key: string) => new Date(`${key}:00+09:00`).toISOString();
export const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00+09:00`).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" });

/** 그 날의 30분 블록들 */
export function dayBlocks(d: RecruitDay) {
  const out: string[] = [];
  for (let t = toMin(`${d.date}T${d.from}`); t < toMin(`${d.date}T${d.to}`); t += BLOCK_MIN) out.push(toKey(t));
  return out;
}

export const startOf = (r: RecruitApplicantRow) => (r.schedule?.startsAt ? keyOfDate(r.schedule.startsAt) : null);
export const panelOf = (r: RecruitApplicantRow) => ROLES.map((role) => ({ role, id: r.schedule?.[role.field] ?? null }));

/** 카드 한 장의 문제들(겹침·불가·지인·지원자 시간 밖). */
export function issuesOf(
  row: RecruitApplicantRow,
  all: RecruitApplicantRow[],
  pool: Record<string, { unavailable?: string[] }>,
  name: (id: string) => string,
): string[] {
  const start = startOf(row);
  if (!start) return [];
  const out: string[] = [];
  if (row.availability && !blocksOf(start).every((b) => row.availability!.includes(b))) out.push("지원자가 안 되는 시간");
  for (const other of all) {
    if (other.id === row.id) continue;
    const s = startOf(other);
    if (!s) continue;
    const gap = Math.abs(toMin(s) - toMin(start));
    if (other.track && other.track === row.track && gap < SLOT_MIN) out.push(`${row.track} 면접실이 ${other.name}님과 겹침`);
    if (gap < 50)
      for (const { id } of panelOf(row))
        if (id && panelOf(other).some((p) => p.id === id)) out.push(`${name(id)}님이 ${other.name}님 면접과 겹침`);
  }
  for (const { role, id } of panelOf(row)) {
    if (!id) continue;
    if (row.excluded.includes(id)) out.push(`${name(id)}님은 지원자와 아는 사이`);
    if (blocksOf(start).some((b) => pool[id]?.unavailable?.includes(b))) out.push(`${name(id)}님(${role.label}) 불가 시간`);
  }
  return [...new Set(out)];
}
