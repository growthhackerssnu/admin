// 면접 자동 배정(순수 함수). 시각은 모두 서울 시각 문자열("2026-09-05T10:30")로 다룬다 — 30분 블록 키와 같은 모양.
// 슬롯 = 시작부터 90분(문제풀이 25 → 면접 50 → 정리 15). 방은 전형마다 하나(DA 면접실·DS 면접실).
//   방 겹침: 같은 전형끼리 시작이 90분 안쪽이면 안 된다.
//   면접관 겹침: 면접 부분(시작+25 ~ +75분)이 겹치면 안 된다.
//   지원자: 슬롯의 30분 블록 셋이 모두 가능해야 한다(가능 시간을 모르면 아무 때나).
//   면접관: 그 역할을 맡을 수 있고(역할을 아무도 안 정했으면 모두 가능), 블록 셋이 불가가 아니고, 그 지원자를 몰라야 한다.
// 순서: 가능한 슬롯이 적은 지원자부터, 슬롯은 패널 부담 합이 적은 곳(같으면 이른 시각)부터, 역할마다 지금까지 적게 맡은 사람.

export const ROLES = ["lead", "da", "ds", "staff"] as const;
export type Role = (typeof ROLES)[number];
export const SLOT_MIN = 90;
const BLOCK_MIN = 30;
const INTERVIEW_FROM = 25;
const INTERVIEW_TO = 75;

export type PlanDay = { date: string; from: string; to: string };
export type Pool = Record<string, { roles?: Role[]; unavailable?: string[] }>;
export type Panel = Partial<Record<Role, string | null>>;
export type SchedApplicant = {
  id: string;
  track: "DA" | "DS" | null;
  availability: string[] | null;
  excluded: string[];
  start: string | null;
  panel: Panel;
};

const toMin = (key: string) => {
  const [d, t] = key.split("T");
  const [y, m, day] = d!.split("-").map(Number);
  const [h, mi] = t!.split(":").map(Number);
  return Date.UTC(y!, m! - 1, day!, h!, mi!) / 60000;
};
const toKey = (min: number) => new Date(min * 60000).toISOString().slice(0, 16);

/** 그 날 가능한 시작 시각들(30분 간격, 끝나는 시각이 to를 넘지 않게). */
export function slotStarts(days: PlanDay[]) {
  const out: string[] = [];
  for (const d of days) {
    const from = toMin(`${d.date}T${d.from}`);
    const to = toMin(`${d.date}T${d.to}`);
    for (let t = from; t + SLOT_MIN <= to; t += BLOCK_MIN) out.push(toKey(t));
  }
  return out;
}

/** 슬롯이 덮는 30분 블록 셋 */
export const blocksOf = (start: string) => [0, 1, 2].map((i) => toKey(toMin(start) + i * BLOCK_MIN));
export const roomClash = (a: string, b: string) => Math.abs(toMin(a) - toMin(b)) < SLOT_MIN;
export const interviewerClash = (a: string, b: string) => Math.abs(toMin(a) - toMin(b)) < INTERVIEW_TO - INTERVIEW_FROM;

export type AutoResult = {
  assigned: { id: string; start: string; panel: Record<Role, string> }[];
  failed: { id: string; reason: string }[];
};

export function autoSchedule(input: { days: PlanDay[]; pool: Pool; members: string[]; applicants: SchedApplicant[] }): AutoResult {
  const starts = slotStarts(input.days);
  const anyRoles = Object.values(input.pool).some((p) => p.roles?.length);
  const canRole = (m: string, r: Role) => !anyRoles || !!input.pool[m]?.roles?.includes(r);
  const unavailable = new Map(input.members.map((m) => [m, new Set(input.pool[m]?.unavailable ?? [])]));
  const freeAt = (m: string, start: string) => blocksOf(start).every((b) => !unavailable.get(m)?.has(b));

  // 이미 정해진 일정(시작·면접관)은 그대로 두고 그 위에 쌓는다
  const busy = new Map<string, string[]>(); // 회원 → 맡은 슬롯 시작들
  const rooms: { track: string; start: string }[] = [];
  const load = new Map<string, number>();
  const book = (m: string, start: string) => {
    busy.set(m, [...(busy.get(m) ?? []), start]);
    load.set(m, (load.get(m) ?? 0) + 1);
  };
  for (const a of input.applicants) {
    if (!a.start) continue;
    if (a.track) rooms.push({ track: a.track, start: a.start });
    for (const r of ROLES) if (a.panel[r]) book(a.panel[r]!, a.start);
  }
  const memberFree = (m: string, start: string) => freeAt(m, start) && !(busy.get(m) ?? []).some((s) => interviewerClash(s, start));

  const fits = (a: SchedApplicant, start: string) =>
    (!a.availability || blocksOf(start).every((b) => a.availability!.includes(b))) &&
    !rooms.some((r) => r.track === (a.track ?? "") && roomClash(r.start, start));

  /** 이 슬롯에 역할별로 사람을 채운다(이미 정해진 사람은 둔다). 못 채우면 null. */
  const panelFor = (a: SchedApplicant, start: string): Record<Role, string> | null => {
    const chosen: Partial<Record<Role, string>> = {};
    const used = new Set(ROLES.map((r) => a.panel[r]).filter(Boolean) as string[]);
    for (const r of ROLES) {
      if (a.panel[r]) {
        chosen[r] = a.panel[r]!;
        continue;
      }
      const pick = input.members
        .filter((m) => canRole(m, r) && !used.has(m) && !a.excluded.includes(m) && memberFree(m, start))
        .sort((x, y) => (load.get(x) ?? 0) - (load.get(y) ?? 0) || x.localeCompare(y))[0];
      if (!pick) return null;
      chosen[r] = pick;
      used.add(pick);
    }
    return chosen as Record<Role, string>;
  };

  const result: AutoResult = { assigned: [], failed: [] };
  const todo = input.applicants
    .filter((a) => !a.start || ROLES.some((r) => !a.panel[r]))
    .map((a) => ({ a, options: a.start ? [a.start] : starts.filter((s) => fits(a, s)) }))
    .sort((x, y) => x.options.length - y.options.length);

  for (const { a } of todo) {
    if (!a.track && !a.start) {
      result.failed.push({ id: a.id, reason: "전형(DA·DS)을 몰라 면접실을 정할 수 없습니다" });
      continue;
    }
    // 앞 지원자를 배정하며 방·사람이 찼으니 다시 거른다
    const options = a.start ? [a.start] : starts.filter((s) => fits(a, s));
    if (!options.length) {
      result.failed.push({ id: a.id, reason: a.availability ? "가능한 시간에 빈 면접실이 없습니다" : "면접 날짜·시간대를 먼저 정하세요" });
      continue;
    }
    let best: { start: string; panel: Record<Role, string>; cost: number } | null = null;
    for (const start of options) {
      const panel = panelFor(a, start);
      if (!panel) continue;
      const cost = ROLES.reduce((sum, r) => sum + (load.get(panel[r]) ?? 0), 0);
      if (!best || cost < best.cost) best = { start, panel, cost };
    }
    if (!best) {
      result.failed.push({ id: a.id, reason: "가능한 시간에 맞는 면접관 4명을 찾지 못했습니다(불가 시간·지인·역할 확인)" });
      continue;
    }
    if (a.track && !a.start) rooms.push({ track: a.track, start: best.start });
    for (const r of ROLES) if (!a.panel[r]) book(best.panel[r], best.start);
    result.assigned.push({ id: a.id, start: best.start, panel: best.panel });
  }
  return result;
}
