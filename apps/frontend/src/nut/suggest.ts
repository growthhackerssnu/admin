// 내용(내역명)을 보고 알맞은 항목을 추천한다.
//   1. 비슷한 내용으로 적은 지난 거래(이번 반기 거래 + 지난 반기 categoryHints)가 어느 항목에 들어갔는지 모아 표를 준다.
//      지난 반기 항목 이름은 "24-2 정규 프로젝트 팀별 지원"·"10기 리크루팅"처럼 기간이 붙어 있어서,
//      기간 표시를 떼고 이번 반기 항목 중 이름이 가장 비슷한 것에 표를 넘긴다.
//   2. 내용에 항목 이름이 들어 있으면("리크루팅 점심" → "20기 리크루팅") 그 항목에도 점수를 준다.
// 비슷함은 글자 두 개씩 묶음(bigram)의 겹침(Dice)이라 띄어쓰기·조사가 달라도 잡힌다.
// ponytail: 매 입력마다 지난 기록(최대 3000건)을 훑는다. 묶음은 데이터마다 한 번만 만들어 두므로 충분히 빠르다.
import { categoryOptions, teamsFor } from "./shared";
import type { FinanceOverview, LedgerType } from "./types";

type Option = { value: string; label: string };
type OptionGroup = { label: string; options: Option[] };
type Record_ = { grams: Set<string>; bucket: string; value?: string };

const squash = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
// 기간·기수·괄호 꼬리표를 뗀 이름("24-2 정규 프로젝트 팀별 지원" → "정규 프로젝트 팀별 지원").
export const stripPeriod = (name: string) =>
  name
    .replace(/\d{2}[-.]\s?(?:\d|[WS])Q?(?:[-\s]?S)?/gi, " ")
    .replace(/\d+\s?(?:기|학기|월|차)/g, " ")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ");

// 학회에서 줄여 쓰는 말 → 항목 이름에 쓰는 말. 내용에만 적용한다.
const ALIASES: [RegExp, string][] = [
  [/리엠/g, "리크루팅 MT"],
  [/대협/g, "대외협력"],
  [/기지비/g, "기술 지원비"],
  [/팀지비/g, "팀 지원비"],
  [/멘멘/g, "멘토멘티"],
  [/에듀/g, "교육"],
];
const expand = (detail: string) => ALIASES.reduce((text, [pattern, word]) => text.replace(pattern, word), detail);

function grams(text: string): Set<string> {
  const t = squash(text);
  if (t.length < 2) return new Set(t ? [t] : []);
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

export function dice(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const g of a) if (b.has(g)) shared++;
  return (2 * shared) / (a.size + b.size);
}

// 데이터(반기)마다 한 번: 거래 기록의 묶음과 항목 이름의 묶음.
const cache = new WeakMap<FinanceOverview, Partial<Record<LedgerType, { records: Record_[]; options: (Option & { grams: Set<string> })[] }>>>();
function prepared(data: FinanceOverview, type: LedgerType) {
  const byType = cache.get(data) ?? {};
  cache.set(data, byType);
  if (byType[type]) return byType[type]!;
  const options = (categoryOptions(data, type) as Option[]).map((o) => ({ ...o, grams: grams(stripPeriod(o.label)) }));
  const valid = new Set(options.map((o) => o.value));
  const records: Record_[] = [
    ...data.ledger
      .filter((entry) => entry.type === type)
      .map((entry) => {
        const value = type === "expense" ? entry.budgetNodeId : entry.bucket;
        return { grams: grams(expand(entry.detail)), bucket: entry.bucket, value: value && valid.has(value) ? value : undefined };
      }),
    ...(data.categoryHints ?? [])
      .filter((hint) => hint.type === type)
      .map((hint) => ({ grams: grams(expand(hint.detail)), bucket: hint.bucket })),
  ];
  byType[type] = { records, options };
  return byType[type]!;
}

const NEIGHBORS = 10;
const MIN_DETAIL_SIM = 0.3;
const MIN_NAME_SIM = 0.5;
const MIN_SCORE = 0.3;

/** 내용으로 고른 추천 항목(잘 맞는 것부터, 최대 limit개). 내용이 두 글자 미만이면 빈 배열. */
export function suggestCategories(data: FinanceOverview, type: LedgerType, detail: string, limit = 3): Option[] {
  if (squash(detail).length < 2) return [];
  const { records, options } = prepared(data, type);
  const expanded = expand(detail);
  const query = grams(expanded);
  const score = new Map<string, number>();
  const add = (value: string, points: number) => score.set(value, (score.get(value) ?? 0) + points);

  // 지난 기록의 항목 이름 → 이번 반기 항목(가장 비슷한 이름). 같은 이름은 한 번만 계산한다.
  const mapped = new Map<string, string | undefined>();
  const toOption = (bucket: string) => {
    if (!mapped.has(bucket)) {
      const target = grams(stripPeriod(bucket));
      let best: { value: string; sim: number } | undefined;
      for (const option of options) {
        const sim = dice(target, option.grams);
        if (sim >= MIN_NAME_SIM && (!best || sim > best.sim)) best = { value: option.value, sim };
      }
      mapped.set(bucket, best?.value);
    }
    return mapped.get(bucket);
  };

  records
    .map((record) => ({ record, sim: dice(query, record.grams) }))
    .filter((row) => row.sim >= MIN_DETAIL_SIM)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, NEIGHBORS)
    .forEach(({ record, sim }) => {
      const value = record.value ?? toOption(record.bucket);
      if (value) add(value, sim);
    });

  const plain = squash(expanded);
  for (const option of options) {
    const name = squash(stripPeriod(option.label));
    if (name.length >= 2 && plain.includes(name)) add(option.value, 0.8);
    else {
      const sim = dice(query, option.grams);
      if (sim >= 0.3) add(option.value, sim * 0.6);
    }
  }

  return [...score.entries()]
    .filter(([, points]) => points >= MIN_SCORE)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value]) => options.find((o) => o.value === value)!)
    .map(({ value, label }) => ({ value, label }));
}

/**
 * 프로젝트·운영팀 지원비 항목이면 어느 팀 돈인지 추천한다(잘 맞는 것부터, 최대 limit개).
 *   1. 내용에 팀 이름이 들어 있으면("팀지원비 · 트이다" → 트이다) 가장 큰 점수.
 *   2. 비슷한 내용의 이번 반기 거래가 이어진 팀.
 *   3. 같은 사람(청구자)이 이번 반기에 가장 많이 쓴 팀.
 * 팀이 필요 없는 항목이면 빈 배열.
 */
export function suggestTeams(
  data: FinanceOverview,
  bucket: string,
  detail: string,
  claimant?: string | { personId?: string; name?: string },
  limit = 3,
): Option[] {
  const teams = teamsFor(data, bucket);
  if (!teams.length) return [];
  const ids = new Set(teams.map((team) => team.id));
  const score = new Map<string, number>();
  const add = (id: string, points: number) => score.set(id, (score.get(id) ?? 0) + points);

  const plain = squash(expand(detail));
  for (const team of teams) {
    const name = squash(team.name);
    if (name.length >= 2 && plain.includes(name)) add(team.id, 1);
  }
  const query = grams(expand(detail));
  const linked = data.ledger.filter((entry) => entry.teamId && ids.has(entry.teamId));
  if (query.size)
    linked
      .map((entry) => ({ id: entry.teamId!, sim: dice(query, grams(expand(entry.detail))) }))
      .filter((row) => row.sim >= 0.5)
      .sort((a, b) => b.sim - a.sim)
      .slice(0, NEIGHBORS)
      .forEach(({ id, sim }) => add(id, sim * 0.5));
  // 같은 사람: 그핵드인 페이지가 있으면 그것으로(동명이인), 없으면 이름으로.
  const who = typeof claimant === "string" ? { name: claimant } : (claimant ?? {});
  const mine = who.personId
    ? linked.filter((entry) => entry.claimantPersonId === who.personId)
    : who.name
      ? linked.filter((entry) => !entry.claimantPersonId && entry.claimant === who.name)
      : [];
  mine.forEach((entry) => add(entry.teamId!, 0.6 / mine.length));

  return [...score.entries()]
    .filter(([, points]) => points >= MIN_SCORE)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id]) => teams.find((team) => team.id === id)!)
    .map((team) => ({ value: team.id, label: team.name }));
}

/** 항목 칸 목록: 예산안과 같은 순서. 대분류(고정지출·프로젝트 수입 …)로 묶는다. */
export function groupedCategories(data: FinanceOverview, type: LedgerType): OptionGroup[] {
  const options = categoryOptions(data, type) as Option[];
  if (type === "income") {
    const groupOf = new Map(data.incomeLines.map((line) => [line.name, line.groupId]));
    return [
      ...data.incomeGroups.map((group) => ({ label: group.name, options: options.filter((o) => groupOf.get(o.value) === group.id) })),
      { label: "예산에 없는 수입", options: options.filter((o) => !groupOf.has(o.value)) },
    ].filter((group) => group.options.length);
  }
  const nodes = new Map(data.budgetTree.map((node) => [node.id, node]));
  const groups = new Map<string, OptionGroup>();
  options.forEach((option) => {
    let root = nodes.get(option.value)!;
    while (root.parentId && nodes.has(root.parentId)) root = nodes.get(root.parentId)!;
    const group = groups.get(root.id) ?? { label: root.name, options: [] };
    group.options.push(option);
    groups.set(root.id, group);
  });
  return [...groups.values()];
}

/** 추천이 있으면 맨 위 "추천" 묶음에 두고, 아래 묶음에서는 뺀다(같은 항목을 두 번 넣지 않는다). */
export function withSuggested(groups: OptionGroup[], suggested: Option[]): OptionGroup[] {
  if (!suggested.length) return groups;
  const picked = new Set(suggested.map((o) => o.value));
  return [
    { label: "추천", options: suggested },
    ...groups
      .map((group) => ({ label: group.label || "전체", options: group.options.filter((o) => !picked.has(o.value)) }))
      .filter((group) => group.options.length),
  ];
}
