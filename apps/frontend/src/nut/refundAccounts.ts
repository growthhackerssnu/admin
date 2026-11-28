import type { RefundAccount } from "./types";

// 빈 칸을 만들 사람: 활동 회원(이메일 있음) 또는 그핵드인 명단(이름·기수만).
export type RefundCandidate = {
  name: string;
  email?: string;
  cohort: string | null;
};

export type RefundCohortGroup = {
  cohort: string;
  accounts: RefundAccount[];
  // 아직 계좌가 없는 사람. 화면에만 있는 빈 칸이고, 계좌를 넣고 저장해야 행이 생긴다.
  placeholders: (RefundCandidate & { key: string })[];
};

export const UNKNOWN_COHORT = "기수 미상";

// "20", "20기", " 20 기 " → "20기". 숫자가 없으면 그대로, 비어 있으면 '기수 미상'.
export function cohortLabel(raw: string | null | undefined) {
  const value = raw?.trim();
  if (!value) return UNKNOWN_COHORT;
  const digits = value.match(/^(\d+)\s*기?$/);
  return digits ? `${Number(digits[1])}기` : value;
}

const nameKey = (name: string) => name.replace(/\s+/g, "");

// 계좌를 기수별로 묶고, 계좌가 없는 사람의 빈 칸을 같은 기수 묶음에 넣는다.
// - 계좌에 기수가 없으면 이메일 → (한 명뿐인) 같은 이름 순으로 명단에서 기수를 찾아 채운다.
// - 같은 사람 판단: 이메일이 같거나, 이름이 같고 기수가 같다(계좌 기수가 비었으면 이름만).
export function buildRefundGroups(
  accounts: RefundAccount[],
  candidates: RefundCandidate[],
): RefundCohortGroup[] {
  const groups = new Map<string, RefundCohortGroup>();
  const group = (cohort: string) => {
    if (!groups.has(cohort))
      groups.set(cohort, { cohort, accounts: [], placeholders: [] });
    return groups.get(cohort)!;
  };

  accounts.forEach((account) => {
    let cohort = cohortLabel(account.cohort);
    if (cohort === UNKNOWN_COHORT) {
      const email = account.email?.toLowerCase();
      const byEmail = email && candidates.find((c) => c.email === email);
      const byName = candidates.filter(
        (c) => c.cohort && nameKey(c.name) === nameKey(account.name),
      );
      const found = byEmail || (byName.length === 1 ? byName[0] : undefined);
      if (found?.cohort) cohort = cohortLabel(found.cohort);
    }
    group(cohort).accounts.push(account);
  });

  const seen = new Set<string>();
  candidates.forEach((candidate) => {
    const cohort = cohortLabel(candidate.cohort);
    const email = candidate.email?.toLowerCase();
    const key = email ?? `${nameKey(candidate.name)}|${cohort}`;
    const sameName = `${nameKey(candidate.name)}|${cohort}`;
    if (seen.has(key) || seen.has(sameName)) return;
    seen.add(key);
    seen.add(sameName);
    const hasAccount = accounts.some(
      (account) =>
        (email && account.email?.toLowerCase() === email) ||
        (nameKey(account.name) === nameKey(candidate.name) &&
          (!account.cohort?.trim() ||
            cohortLabel(account.cohort) === cohort)),
    );
    if (!hasAccount)
      group(cohort).placeholders.push({ ...candidate, email, cohort, key });
  });

  const order = (cohort: string) => parseInt(cohort, 10) || 9999;
  return [...groups.values()]
    .map((g) => ({
      ...g,
      accounts: g.accounts.sort((a, b) => a.name.localeCompare(b.name, "ko")),
      placeholders: g.placeholders.sort((a, b) =>
        a.name.localeCompare(b.name, "ko"),
      ),
    }))
    .sort((a, b) => order(a.cohort) - order(b.cohort));
}

// 그핵드인 명단에 있는 기수(최신순). '새 기수 불러오기' 기본값은 맨 앞(가장 최근 기수).
export function cohortsNewestFirst(people: RefundCandidate[]) {
  return [...new Set(people.map((p) => cohortLabel(p.cohort)))]
    .filter((cohort) => cohort !== UNKNOWN_COHORT)
    .sort((a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0));
}
