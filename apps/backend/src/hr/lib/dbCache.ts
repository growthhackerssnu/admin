import { prisma } from "@/lib/prisma";
import { CACHE_TTL_MS, memoryGet, memorySet, singleFlight } from "./memoryCache";

// 메모리 → hr.people_cache(DB) 순서로 캐시를 읽는다. DB에 낡은 값이라도 있으면 일단 그걸
// 돌려주고 뒤에서 새로 만든다(만료 직후 첫 사람이 원본을 기다리지 않게). 아예 없을 때만
// 기다린다. 백서 목록(whitepapers.ts)과 퀘스트 목록(quests.ts)이 같이 쓴다.
export async function readThrough<T>(key: string, build: () => Promise<T | null>, ttlMs = CACHE_TTL_MS): Promise<T | null> {
  const inMemory = memoryGet<T>(key, ttlMs);
  if (inMemory) return inMemory;

  const refresh = () =>
    singleFlight(`${key}:build`, async () => {
      const data = await build();
      if (data === null) return null;
      await prisma.peopleCache.upsert({
        where: { key },
        create: { key, data: data as unknown as object, fetchedAt: new Date() },
        update: { data: data as unknown as object, fetchedAt: new Date() },
      });
      memorySet(key, data);
      return data;
    });

  const row = await singleFlight(key, () => prisma.peopleCache.findUnique({ where: { key } }));
  if (!row) return refresh();
  const data = row.data as unknown as T;
  if (Date.now() - row.fetchedAt.getTime() >= ttlMs) {
    void refresh().catch((err) => console.error(`[cache] ${key} 재생성 실패`, err));
  } else {
    memorySet(key, data, row.fetchedAt.getTime());
  }
  return data;
}

/** people_cache 한 행(JSON 객체)에 주어진 키만 합쳐 쓴다. 여러 곳이 동시에 써도 서로의 키를 지우지 않는다. */
export async function mergeCacheRecord(key: string, records: object): Promise<void> {
  const data = JSON.stringify(records);
  await prisma.$executeRaw`
    INSERT INTO "hr"."people_cache" ("key", "data", "fetched_at") VALUES (${key}, ${data}::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "data" = "people_cache"."data" || EXCLUDED."data", "fetched_at" = EXCLUDED."fetched_at"`;
}
