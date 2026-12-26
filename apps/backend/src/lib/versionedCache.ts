// 잘 안 바뀌는 큰 데이터를 DB에서 매번 통째로 내려받지 않게 하는 메모리 캐시(Supabase egress 절약, 2026-12-26).
//
// 시간(TTL)이 아니라 버전으로 맞춘다: 읽을 때마다 DB에 버전(수십 바이트)만 묻고, 지난번과 같으면 메모리에 있는 것을
// 준다. 그래서 다른 Cloud Run 인스턴스나 스크립트가 고친 것도 바로 보인다.
// 돌려주는 값은 여러 요청이 같이 쓴다 — 고치지 말고, 고쳐야 하면 복사해서 쓴다.
type Entry = { version: string; data: unknown };
const store = new Map<string, Entry>();

/** version은 load보다 먼저 읽는다: 그 사이에 바뀌면 다음 읽기에서 버전이 달라져 다시 받는다. */
export async function versioned<T>(key: string, version: () => Promise<string>, load: () => Promise<T>): Promise<T> {
  const current = await version();
  const hit = store.get(key);
  if (hit && hit.version === current) return hit.data as T;
  const data = await load();
  store.set(key, { version: current, data });
  return data;
}

export function clearVersionedCache(): void {
  store.clear();
}
