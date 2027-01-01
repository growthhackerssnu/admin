// Notion을 지금 기수·분기에 맞춘다.
// 운영 기수를 바꿀 때(PUT /api/v1/admin/operating-cohort → Inngest COHORT_SWITCH_EVENT)와 분기가 바뀌는 날(Inngest quarterSwitchCron).
//   보기: Tasks·People·Guides처럼 기수 속성이 있는 DB의 보기에서 옛 운영 기수가 걸린 필터를 새 기수로. "19·20기"면 "20·21기"로 민다.
//     아직 아무도 없는 기수는 걸지 않는다: 21기가 없으면 "20기"만 걸어 두고, 21기가 처음 들어오면 "20·21기"로 넓힌다(widenCohortFilters).
//     분기도 같다: "26-4Q"면 "27-1Q", "26-4Q·27-1Q"면 "27-1Q·27-2Q". 선택지가 아직 없으면 먼저 만든다.
//   템플릿: 회의록 템플릿의 운영 기수와 관련 인원(담당부서의 새 기수 운영진).
// 지난 기수의 기록은 두고 지금 쓰는 화면만 바꾼다: 이름에 기수·분기가 적힌 보기, 팀 페이지가 아닌 행(수주 기업·지난 회의) 안의 보기는 건너뛴다.
// 이미 새 기수인 것은 바뀌지 않아 여러 번 돌려도 같다. 진행 상태와 바꾸기 전 값은 hr.people_cache "cohort-switch"·"quarter-switch".
import type { OpsRole } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { addOptions, notionApi as notion, parseCohort, parseQuarter, withOptions, type DataSource } from "@/hr/lib/notionOptions";
import { recentUpdateLabel } from "@/hr/lib/quarter";
import { COHORT_SWITCH_KEY } from "@/pr/site";

export const COHORT_SWITCH_EVENT = "portal/cohort.switch";
const COHORT_KEY = COHORT_SWITCH_KEY;
const QUARTER_KEY = "quarter-switch";
const TEAMS_DB = "Teams"; // 이 DB의 행은 팀 페이지라 늘 지금 화면이다
const TEMPLATE_COHORT = "운영 기수";
const TEMPLATE_PEOPLE = "관련 인원";
const TEMPLATE_DEPARTMENT = "담당부서";
const PERSON_PROPERTY = "Notion ID"; // People DB: 그 사람의 Notion 계정

// 회의록 템플릿의 담당부서 → 회의에 들어가는 직책.
const DEPARTMENT_ROLES: Record<string, readonly OpsRole[]> = {
  운영진: ["president", "vice_president", "treasurer", "external_lead", "hr_lead", "pr_lead"],
  회장단: ["president", "vice_president"],
  DH: ["external_lead", "external_member"],
  HR: ["hr_lead", "hr_member"],
  PR: ["pr_lead", "pr_member"],
  EDU: ["edu_lead", "edu_member"],
};

/** 필터에 적힌 값을 차례대로 세는 단위. */
export type Unit = {
  parse: (text: string) => number | null;
  /** original의 표기("19"·"19기")를 따라 적는다 */
  format: (n: number, original: string) => string;
  /** 이 단위를 담는 속성인가 */
  property: RegExp;
};
export const COHORT: Unit = {
  parse: parseCohort,
  format: (n, original) => original.replace(/^\d+/, String(n)),
  property: /기수$/,
};
// 26-4Q → 26*4+3
export const QUARTER: Unit = {
  parse: parseQuarter,
  format: (n) => `${String(Math.floor(n / 4)).padStart(2, "0")}-${(n % 4) + 1}Q`,
  property: /./,
};

export type CohortSwitchStatus = {
  from: number;
  to: number;
  state: "running" | "done" | "failed";
  at: string;
  views: number;
  templates: number;
  /** Notion 계정이 People DB에 없어 템플릿에 못 넣은 사람 */
  missing: string[];
  failed: string[];
  backup: { id: string; value: unknown }[];
  /** 다음 기수가 아직 없어 좁혀 둔 보기. 그 기수가 들어오면 full로 바꾼다. */
  waiting?: WaitingView[];
};
export type WaitingView = { id: string; label: string; source: string; now: Json; full: Json; names: [string, string[]][] };

type Json = Record<string, unknown>;

/** "19기" → "20기", ["19","20"] → ["20","21"]. 가장 이른 값이 from일 때만. 아니면 null. max보다 뒤의 값은 뺀다. */
export function shiftValue(unit: Unit, value: unknown, from: number, to: number, max = Infinity): string | string[] | null {
  const list = Array.isArray(value) ? value : [value];
  const numbers = list.map((v) => (typeof v === "string" ? unit.parse(v) : null));
  if (!numbers.length || numbers.includes(null) || Math.min(...(numbers as number[])) !== from) return null;
  const moved = list.flatMap((v: string, i) => (numbers[i]! + to - from <= max ? [unit.format(numbers[i]! + to - from, v)] : []));
  return Array.isArray(value) ? moved : moved[0]!;
}

/** {select:{equals:"19기"}} 같은 조건 하나. 바꿀 게 없으면 null. */
function shiftCondition(unit: Unit, condition: unknown, from: number, to: number, max: number, used: (names: string[]) => void): Json | null {
  if (!condition || typeof condition !== "object") return null;
  for (const type of ["select", "multi_select"]) {
    const test = (condition as Json)[type] as Json | undefined;
    for (const op of ["equals", "contains"]) {
      const next = test && op in test ? shiftValue(unit, test[op], from, to, max) : null;
      if (next) used([next].flat());
      if (next) return { ...(condition as Json), [type]: { ...test, [op]: next } };
    }
  }
  return null;
}

/** 보기의 filter·quick_filters 중 바뀌는 것만. 없으면 null. isTarget은 속성 id나 이름을 받고, used로 새로 쓰는 선택지를 알린다. */
export function shiftView(
  unit: Unit,
  view: { filter?: unknown; quick_filters?: unknown },
  isTarget: (property: string) => boolean,
  from: number,
  to: number,
  used: (property: string, names: string[]) => void = () => {},
  max = Infinity,
): Json | null {
  const quick = Object.entries((view.quick_filters ?? {}) as Json).flatMap(([id, condition]) => {
    const next = isTarget(id) ? shiftCondition(unit, condition, from, to, max, (names) => used(id, names)) : null;
    return next ? [[id, next] as const] : [];
  });
  let moved = false;
  const walk = (node: unknown): unknown => {
    if (!node || typeof node !== "object") return node;
    const n = node as Json;
    for (const group of ["and", "or"]) if (Array.isArray(n[group])) return { ...n, [group]: (n[group] as unknown[]).map(walk) };
    const next = typeof n.property === "string" && isTarget(n.property) ? shiftCondition(unit, n, from, to, max, (names) => used(n.property as string, names)) : null;
    if (next) moved = true;
    return next ?? n;
  };
  const filter = walk(view.filter);
  if (!quick.length && !moved) return null;
  return { ...(quick.length ? { quick_filters: Object.fromEntries(quick) } : {}), ...(moved ? { filter } : {}) };
}

/** 이름에 기수나 분기가 적혀 있으면 그때의 기록이다. */
export const namesPeriod = (name: string) => /\d+\s*기|\d{2}\s*[-.]\s*\d\s*Q/i.test(name);

async function all<T>(path: string, key = "results"): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  do {
    const page: Json = await notion(`${path}${path.includes("?") ? "&" : "?"}page_size=100${cursor ? `&start_cursor=${cursor}` : ""}`);
    out.push(...(page[key] as T[]));
    cursor = page.has_more ? (page.next_cursor as string) : null;
  } while (cursor);
  return out;
}

type Parent = { type: string; page_id?: string; database_id?: string; data_source_id?: string; block_id?: string };
type Titled = { title?: { plain_text: string }[]; properties?: Record<string, { type: string; title?: { plain_text: string }[] }>; parent?: Parent };
type View = { id: string; name?: string; parent?: Parent; filter?: unknown; quick_filters?: unknown };
type Template = { id: string; name: string };

const titleOf = (o: Titled) =>
  (o.title ?? Object.values(o.properties ?? {}).find((p) => p.type === "title")?.title ?? []).map((t) => t.plain_text).join("");

/** 그 보기가 지난 기록 안에 있는가: 팀 페이지·템플릿이 아닌 DB 행 안이거나, 제목에 기수·분기가 적힌 페이지 안. */
function recordChecker(templateIds: Set<string>) {
  const seen = new Map<string, Promise<Titled>>();
  const get = (path: string) => {
    if (!seen.has(path)) seen.set(path, notion<Titled>(path));
    return seen.get(path)!;
  };
  return async (view: View): Promise<boolean> => {
    let parent = view.parent;
    for (let depth = 0; parent && depth < 12; depth++) {
      if (parent.page_id) {
        if (templateIds.has(parent.page_id)) return false;
        const page = await get(`pages/${parent.page_id}`);
        if (namesPeriod(titleOf(page))) return true;
        const db = page.parent?.database_id;
        if (db && titleOf(await get(`databases/${db}`)) !== TEAMS_DB) return true;
        parent = page.parent;
      } else if (parent.database_id) parent = (await get(`databases/${parent.database_id}`)).parent;
      else if (parent.block_id) parent = (await get(`blocks/${parent.block_id}`)).parent;
      else return false;
    }
    return false;
  };
}

export async function readCohortSwitch(): Promise<CohortSwitchStatus | null> {
  const row = await prisma.peopleCache.findUnique({ where: { key: COHORT_KEY } });
  return (row?.data as unknown as CohortSwitchStatus | undefined) ?? null;
}

async function saveStatus(status: CohortSwitchStatus, key = COHORT_KEY) {
  const data = status as unknown as object;
  await prisma.peopleCache.upsert({ where: { key }, create: { key, data, fetchedAt: new Date() }, update: { data, fetchedAt: new Date() } });
}

export const startCohortSwitch = (from: number, to: number) =>
  saveStatus({ from, to, state: "running", at: new Date().toISOString(), views: 0, templates: 0, missing: [], failed: [], backup: [] });

// 새 기수의 운영진: 직책과 Notion 계정.
async function roster(cohort: number) {
  const members = await prisma.member.findMany({
    where: { role: "acting", claimedPersonEntry: { cohortNormalized: String(cohort) } },
    select: { displayName: true, opsRoles: { select: { opsRole: true } }, claimedPersonEntry: { select: { notionPageId: true } } },
  });
  return Promise.all(
    members
      .filter((m) => m.opsRoles.length)
      .map(async (m) => {
        const page = await notion<{ properties: Record<string, { people?: { id: string }[] }> }>(`pages/${m.claimedPersonEntry!.notionPageId}`);
        return { name: m.displayName, roles: m.opsRoles.map((r) => r.opsRole), notionUser: page.properties[PERSON_PROPERTY]?.people?.[0]?.id ?? null };
      }),
  );
}

export async function switchNotion(unit: Unit, from: number, to: number, { dryRun = false, log = (_: string) => {} } = {}): Promise<CohortSwitchStatus> {
  const status: CohortSwitchStatus = { from, to, state: "done", at: new Date().toISOString(), views: 0, templates: 0, missing: [], failed: [], backup: [] };
  // 기수는 지금 사람이 있는 데까지만 건다. 분기는 미리 준비하는 것이라 다음 분기도 건다.
  const max = unit === COHORT ? Math.max(to, await newestCohort()) : Infinity;
  const waiting: WaitingView[] = [];
  const found: DataSource[] = [];
  let cursor: string | null = null;
  do {
    const page: { results: DataSource[]; has_more: boolean; next_cursor: string | null } = await notion("search", "POST", {
      filter: { property: "object", value: "data_source" },
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    found.push(...page.results);
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor);

  const options = (p: DataSource["properties"][string]) => (p.select ?? p.multi_select)?.options ?? [];
  const sources = found.flatMap((ds) => {
    const properties = Object.entries(ds.properties).filter(([name, p]) => unit.property.test(name) && options(p).some((o) => unit.parse(o.name) === from));
    return properties.length ? [{ ds, byKey: new Map(properties.flatMap(([name, p]) => [name, p.id, decodeURIComponent(p.id)].map((key) => [key, p] as const))) }] : [];
  });
  // 템플릿 안의 보기는 앞으로 만들 페이지에 복사되니 바꾼다.
  const templates = await Promise.all(found.map(async (ds) => ({ ds, list: await all<Template>(`data_sources/${ds.id}/templates`, "templates").catch(() => []) })));
  const isRecord = recordChecker(new Set(templates.flatMap((t) => t.list.map((x) => x.id))));

  const change = async (label: string, path: string, body: Json, before: unknown, kind: "views" | "templates") => {
    log(`${kind} ${label}: ${JSON.stringify(body)}`);
    try {
      if (!dryRun) await notion(path, "PATCH", body);
      status.backup.push({ id: path, value: before });
      status[kind]++;
    } catch (err) {
      console.error(`[cohort-switch] ${path} 실패`, err);
      status.failed.push(label);
    }
  };

  for (const { ds, byKey } of sources) {
    const views = await all<{ id: string }>(`views?data_source_id=${ds.id}`);
    const plans = await Promise.all(
      views.map(async ({ id }) => {
        // API가 모르는 종류의 보기(page 등)는 읽지 못한다 — 기수 필터가 걸릴 수 없는 것이라 넘어간다.
        const view = await notion<View>(`views/${id}`).catch((err: { code?: string }) => {
          if (err.code === "validation_error" || err.code === "object_not_found") return null;
          throw err;
        });
        const names: [string, string[]][] = [];
        const body = view && shiftView(unit, view, (p) => byKey.has(p), from, to, (p, list) => names.push([p, list]), max);
        if (!body) return null;
        const label = `${titleOf(ds)} ${view.name || "(이름 없음)"}`;
        if (namesPeriod(view.name ?? "") || (await isRecord(view))) {
          log(`기록이라 둠 ${label}`);
          return null;
        }
        const fullNames: [string, string[]][] = [];
        const full = shiftView(unit, view, (p) => byKey.has(p), from, to, (p, list) => fullNames.push([p, list]))!;
        if (JSON.stringify(full) !== JSON.stringify(body)) waiting.push({ id, label, source: ds.id, now: body, full, names: fullNames });
        return { id, label, body, names, before: { filter: view.filter, quick_filters: view.quick_filters } };
      }),
    );
    // 없는 선택지로는 필터를 걸 수 없어 먼저 만든다.
    for (const [property, list] of plans.flatMap((p) => p?.names ?? [])) {
      const target = byKey.get(property)!;
      if (!withOptions(options(target), list)) continue;
      log(`선택지 ${titleOf(ds)} ${list.join(", ")}`);
      if (!dryRun) await addOptions(ds, target, list);
    }
    await Promise.all(plans.map((p) => p && change(p.label, `views/${p.id}`, p.body, p.before, "views")));
  }

  if (unit !== COHORT) return status;
  if (waiting.length) status.waiting = waiting;
  const people = await roster(to);
  const missing = new Set<string>();
  for (const { ds, list } of templates) {
    if (!(TEMPLATE_COHORT in ds.properties) || !(TEMPLATE_PEOPLE in ds.properties)) continue;
    for (const { id, name } of list) {
      const page = await notion<{ properties: Record<string, Json> }>(`pages/${id}`);
      const now = (page.properties[TEMPLATE_COHORT]?.select as { name: string } | null)?.name;
      const departments = ((page.properties[TEMPLATE_DEPARTMENT]?.multi_select ?? []) as { name: string }[]).map((d) => d.name);
      const roles = departments.flatMap((d) => DEPARTMENT_ROLES[d] ?? []);
      if ((now !== `${from}기` && now !== `${to}기`) || !roles.length) continue;
      const invited = people.filter((p) => p.roles.some((r) => roles.includes(r)));
      if (!invited.length) continue; // 새 기수 직책을 아직 안 정했다
      for (const p of invited) if (!p.notionUser) missing.add(p.name);
      const users = invited.flatMap((p) => (p.notionUser ? [{ object: "user", id: p.notionUser }] : []));
      await change(
        name,
        `pages/${id}`,
        { properties: { [TEMPLATE_COHORT]: { select: { name: `${to}기` } }, [TEMPLATE_PEOPLE]: { people: users } } },
        { cohort: now, people: page.properties[TEMPLATE_PEOPLE]?.people },
        "templates",
      );
    }
  }
  status.missing = [...missing];
  return status;
}

/** 활동 중인 가장 새 기수 */
async function newestCohort(): Promise<number> {
  const rows = await prisma.member.findMany({ where: { role: "acting", active: true }, select: { claimedPersonEntry: { select: { cohortNormalized: true } } } });
  return Math.max(0, ...rows.map((r) => Number(r.claimedPersonEntry?.cohortNormalized) || 0));
}

// Notion은 값이 하나면 목록을 풀어 돌려주기도 한다.
const sameCondition = (a: unknown, b: unknown) => {
  const plain = (v: unknown) => JSON.stringify(v, (_, x) => (Array.isArray(x) && x.length === 1 ? x[0] : x));
  return plain(a) === plain(b);
};

/** 좁혀 둔 보기를, 다음 기수가 들어왔으면 넓힌다. 그사이 사람이 고친 보기는 두고 잊는다. 회원 동기화가 부른다. */
export async function widenCohortFilters(): Promise<number> {
  const status = await readCohortSwitch();
  if (status?.state !== "done" || !status.waiting?.length || (await newestCohort()) <= status.to) return 0;
  const left: WaitingView[] = [];
  let changed = 0;
  for (const w of status.waiting) {
    try {
      const view = await notion<View>(`views/${w.id}`);
      const quick = (view.quick_filters ?? {}) as Json;
      const untouched =
        Object.entries((w.now.quick_filters ?? {}) as Json).every(([id, condition]) => sameCondition(quick[id], condition)) &&
        (!w.now.filter || sameCondition(view.filter, w.now.filter));
      if (!untouched) continue;
      const ds = await notion<DataSource>(`data_sources/${w.source}`);
      for (const [key, names] of w.names) {
        const property = Object.entries(ds.properties).find(([name, p]) => [name, p.id, decodeURIComponent(p.id)].includes(key))?.[1];
        if (property) await addOptions(ds, property, names);
      }
      await notion(`views/${w.id}`, "PATCH", w.full);
      changed++;
    } catch (err) {
      console.error(`[cohort-switch] ${w.label} 넓히기 실패`, err);
      left.push(w);
    }
  }
  await saveStatus({ ...status, waiting: left });
  return changed;
}

/** Inngest가 부른다. 실패하면 상태에 남기고 다시 던져 재시도하게 한다. */
export async function runCohortSwitch(from: number, to: number) {
  try {
    const result = await switchNotion(COHORT, from, to);
    await saveStatus(result);
    return { views: result.views, templates: result.templates, failed: result.failed, missing: result.missing };
  } catch (err) {
    await saveStatus({ from, to, state: "failed", at: new Date().toISOString(), views: 0, templates: 0, missing: [], failed: [(err as Error).message], backup: [] });
    throw err;
  }
}

/** 지금 분기(한국 시간). */
export const currentQuarter = (now = new Date()) => QUARTER.parse(recentUpdateLabel(now))!;

/** 지난 분기에 걸린 필터를 이번 분기로. 분기 첫날 Inngest가 부른다. */
export async function runQuarterSwitch(now = new Date()) {
  const to = currentQuarter(now);
  const result = await switchNotion(QUARTER, to - 1, to);
  await saveStatus(result, QUARTER_KEY);
  return { views: result.views, failed: result.failed };
}
