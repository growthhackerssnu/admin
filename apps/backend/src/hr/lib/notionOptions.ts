// Notion 선택지(기수·분기)를 새로 만들 때 쓰던 색과 순서를 따른다. 페이지에 없는 값을 쓰면 Notion이 아무 색이나 골라서, 쓰기 전에 여기서 만든다.
//   기수: 빨 주 노 초 파 보 분홍이 일곱 기수마다 돈다(19기 파랑, 20기 보라, 21기 분홍).
//   분기: 1Q 파랑, 2Q 노랑, 3Q 초록, 4Q 빨강.
//   순서: 그 DB가 최신을 위에 두면 위에, 아래에 두면 아래에.
import { callNotionRateLimited } from "./notion";

export type NotionOption = { id?: string; name: string; color?: string };
type SelectProperty = { id: string; type: string; select?: { options: NotionOption[] }; multi_select?: { options: NotionOption[] } };
export type DataSource = { id: string; title?: { plain_text: string }[]; properties: Record<string, SelectProperty> };

// 보기·데이터 소스는 새 API 버전에만 있어 SDK(2.3)로 못 부른다.
export async function notionApi<T = Record<string, unknown>>(path: string, method: "GET" | "POST" | "PATCH" = "GET", body?: object): Promise<T> {
  return callNotionRateLimited(async () => {
    const res = await fetch(`https://api.notion.com/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${process.env.NOTION_API_KEY}`, "Notion-Version": "2026-03-11", "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as (T & { code?: string; message?: string }) | null;
    if (!res.ok || !json) throw Object.assign(new Error(json?.message ?? `Notion HTTP ${res.status}`), { code: json?.code, headers: res.headers });
    return json;
  });
}

const COHORT_COLORS = ["pink", "red", "orange", "yellow", "green", "blue", "purple"]; // 기수 % 7
const QUARTER_COLORS = ["blue", "yellow", "green", "red"]; // 1Q~4Q

/** "21기" → 21, "27-1Q" → 27*4. 기수도 분기도 아니면 null. */
export const parseCohort = (text: string) => Number(text.match(/^(\d{1,3})기?$/)?.[1]) || null;
export const parseQuarter = (text: string) => {
  const m = text.match(/^(\d{2})-([1-4])Q$/);
  return m ? Number(m[1]) * 4 + Number(m[2]) - 1 : null;
};

export function periodColor(name: string): string | undefined {
  const quarter = parseQuarter(name);
  if (quarter !== null) return QUARTER_COLORS[quarter % 4];
  const cohort = parseCohort(name);
  return cohort === null ? undefined : COHORT_COLORS[cohort % 7];
}

/** 새 선택지를 규칙에 맞는 색과 자리로 넣은 전체 목록. 이미 다 있으면 null. */
export function withOptions(options: NotionOption[], names: string[]): NotionOption[] | null {
  const order = (name: string) => parseQuarter(name) ?? parseCohort(name) ?? 0;
  const fresh = [...new Set(names)].filter((name) => !options.some((o) => o.name === name)).sort((a, b) => order(a) - order(b));
  if (!fresh.length) return null;
  const kept = options.map(({ id, name, color }) => ({ id, name, color }));
  const added = fresh.map((name) => ({ name, color: periodColor(name) }));
  const dated = options.map((o) => order(o.name)).filter(Boolean);
  const newestFirst = dated.length > 1 && dated[0]! > dated[dated.length - 1]!;
  return newestFirst ? [...added.reverse(), ...kept] : [...kept, ...added];
}

/** 데이터 소스의 선택 속성에 선택지를 더한다. 옵션 목록은 통째로 바뀌므로 있던 것을 모두 같이 보낸다. */
export async function addOptions(ds: DataSource, property: SelectProperty, names: string[]): Promise<void> {
  const type = property.select ? "select" : "multi_select";
  const options = withOptions(property[type]?.options ?? [], names);
  if (!options) return;
  const updated = await notionApi<DataSource>(`data_sources/${ds.id}`, "PATCH", { properties: { [property.id]: { [type]: { options } } } });
  property[type] = Object.values(updated.properties).find((p) => p.id === property.id)?.[type] ?? { options };
}

const ready = new Set<string>();

/** 페이지에 기수·분기를 쓰기 전에 부른다. 실패해도 쓰기는 막지 않는다(색만 Notion이 고른다). */
export async function ensurePeriodOption(databaseId: string, property: string, name: string): Promise<void> {
  const key = `${databaseId}|${property}|${name}`;
  if (ready.has(key) || !periodColor(name)) return;
  try {
    const db = await notionApi<{ data_sources: { id: string }[] }>(`databases/${databaseId}`);
    const ds = await notionApi<DataSource>(`data_sources/${db.data_sources[0]!.id}`);
    const target = ds.properties[property];
    if (target?.select || target?.multi_select) await addOptions(ds, target, [name]);
    ready.add(key);
  } catch (err) {
    console.error(`[notion-options] ${property} ${name} 선택지를 만들지 못했습니다`, err);
  }
}
