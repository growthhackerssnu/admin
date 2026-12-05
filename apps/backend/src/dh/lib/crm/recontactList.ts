// 수주 관리 "재컨택할 곳": 대협 수주 시도의 ② 과거 기업 재컨택(노션 Company_DB "유의미한 컨택" 시트).
// 미팅·답장으로 실제 대화가 오갔거나 프로젝트를 한 기업을, 그때 담당자에게 다시 연락하도록 모아 준다.
// 이번 시즌에 이미 컨택이 있거나, 재연락 시점을 아직 안 지난 곳은 뺀다.

export type PastContact = {
  companyId: string;
  companyName: string;
  season: string | null;
  at: Date;
  stage: string | null;
  hadMeeting: boolean;
  replied: boolean;
  recontactOn: Date | null;
  counterpart: { contactId: string; name: string; email: string | null } | null;
};
export type PastProjectRow = { companyId: string; companyName: string; season: string | null; contactId: string | null };

export type RecontactItem = {
  company: { id: string; name: string; domain?: string | null };
  last: string | null;
  reason: "project" | "meeting" | "reply";
  counterpart: { contactId: string; name: string; email: string | null } | null;
};

const RANK = { project: 0, meeting: 1, reply: 2 } as const;
// 우리 학회 자체(GH X GH 같은 내부 프로젝트)는 연락할 기업이 아니다.
const OWN_ORG = /^(그로스\s?해커스|growth\s?hackers)/i;

/** 유의미한 컨택만 남겨 기업마다 하나로 묶는다. 프로젝트 > 미팅 > 답장, 같은 급이면 최근 것. */
export function recontactList(
  contacts: PastContact[],
  projects: PastProjectRow[],
  { contactedNow, today }: { contactedNow: Set<string>; today: Date },
): RecontactItem[] {
  const best = new Map<string, RecontactItem & { at: number }>();
  const blocked = new Set(contacts.filter((c) => c.recontactOn && c.recontactOn > today).map((c) => c.companyId));
  const put = (item: RecontactItem & { at: number }) => {
    if (contactedNow.has(item.company.id) || blocked.has(item.company.id) || OWN_ORG.test(item.company.name.trim())) return;
    const prev = best.get(item.company.id);
    if (!prev || RANK[item.reason] < RANK[prev.reason] || (RANK[item.reason] === RANK[prev.reason] && item.at > prev.at))
      best.set(item.company.id, { ...item, counterpart: item.counterpart ?? prev?.counterpart ?? null });
    else if (!prev.counterpart && item.counterpart) prev.counterpart = item.counterpart;
  };
  for (const c of contacts) {
    const reason = c.stage === "won" || c.stage === "completed" ? "project" : c.hadMeeting ? "meeting" : c.replied ? "reply" : null;
    if (!reason) continue;
    put({ company: { id: c.companyId, name: c.companyName }, last: c.season, reason, counterpart: c.counterpart, at: +c.at });
  }
  const byId = new Map(contacts.filter((c) => c.counterpart).map((c) => [c.counterpart!.contactId, c.counterpart!]));
  for (const p of projects)
    put({
      company: { id: p.companyId, name: p.companyName },
      last: p.season,
      reason: "project",
      counterpart: (p.contactId && byId.get(p.contactId)) || null,
      at: 0,
    });
  return [...best.values()]
    .sort((a, b) => RANK[a.reason] - RANK[b.reason] || (b.last ?? "").localeCompare(a.last ?? "") || b.at - a.at)
    .map(({ at: _at, ...item }) => item);
}
