// 회원 분포(people_stats)의 셈. 이름·연락처 없이 인원수만 낸다.

export type StatsProfile = { notionPageId: string; cohort: number; jobField: string[]; department: string[]; team: string[] };
/** 그 프로필로 가입한 회원 계정. */
export type StatsAccount = { notionPageId: string; cohort: number; role: "admin" | "acting" | "alumni"; active: boolean };
export type StatsFilter = { group: "alumni" | "acting" | "all"; cohortFrom?: number; cohortTo?: number };

const norm = (id: string) => id.replace(/-/g, "");

/**
 * 액팅인 프로필 id들. 활동 중인 액팅 계정이 있으면 액팅이다.
 * 계정이 없으면(알럼나이의 절반 이상이 미가입) 알럼나이로 보되, 알럼나이 계정이 아직 하나도 없는 최신 기수는
 * 가입 전인 액팅으로 본다. 관리자 계정은 액팅·알럼나이를 말해 주지 않아 계정이 없는 것처럼 기수로 가른다.
 */
export function actingIds(profiles: StatsProfile[], accounts: StatsAccount[]): Set<string> {
  const byPage = new Map(accounts.filter((a) => a.role !== "admin").map((a) => [norm(a.notionPageId), a]));
  const lastAlumni = Math.max(0, ...accounts.filter((a) => a.role === "alumni").map((a) => a.cohort));
  return new Set(
    profiles
      .filter((p) => {
        const account = byPage.get(norm(p.notionPageId));
        return account ? account.role === "acting" && account.active : lastAlumni > 0 && p.cohort > lastAlumni;
      })
      .map((p) => p.notionPageId),
  );
}

/** 값마다 한 번씩 센다(여러 값인 사람은 각각에 들어가서 합이 인원보다 클 수 있다). 디렉토리 필터와 같은 셈법. */
function distribution(lists: string[][]) {
  const counts = new Map<string, number>();
  for (const list of lists) for (const value of new Set(list)) counts.set(value, (counts.get(value) ?? 0) + 1);
  const missing = lists.filter((list) => list.length === 0).length;
  return {
    filled: lists.length - missing,
    missing,
    counts: [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "ko")),
  };
}

export function peopleStats(profiles: StatsProfile[], accounts: StatsAccount[], filter: StatsFilter) {
  const acting = actingIds(profiles, accounts);
  const people = profiles.filter(
    (p) =>
      (filter.group === "all" || acting.has(p.notionPageId) === (filter.group === "acting")) &&
      p.cohort >= (filter.cohortFrom ?? -Infinity) &&
      p.cohort <= (filter.cohortTo ?? Infinity),
  );
  const cohorts = new Map<number, number>();
  for (const p of people) cohorts.set(p.cohort, (cohorts.get(p.cohort) ?? 0) + 1);
  return {
    total: people.length,
    acting: people.filter((p) => acting.has(p.notionPageId)).length,
    alumni: people.filter((p) => !acting.has(p.notionPageId)).length,
    jobField: distribution(people.map((p) => p.jobField)),
    department: distribution(people.map((p) => p.department)),
    team: distribution(people.map((p) => p.team)),
    cohort: [...cohorts].map(([cohort, count]) => ({ cohort, count })).sort((a, b) => b.cohort - a.cohort),
    note: "filled = 값을 적은 사람, missing = 비어 있는 사람. 비율은 filled를 분모로 하고 missing을 함께 밝힌다. 한 사람이 여러 값을 가질 수 있어 counts의 합은 filled보다 클 수 있다.",
  };
}
