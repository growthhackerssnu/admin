// 사진 URL이 비었거나 쓸 수 없는(로컬 주소 등) 사람의 사진을 지금 다시 올린다.
// 평소엔 목록 재구성 때 자동으로 되지만(실패·빈 URL은 24시간 뒤 재시도), 바로 복구할 때 쓴다.
//   cd apps/backend && npx tsx --env-file=.env.local scripts/hr/resyncProfileImages.ts
import { prisma } from "@/lib/prisma";
import { PROBE_KEY, syncProfileImages } from "@/hr/lib/profileImageSync";

async function main() {
  const list = await prisma.peopleCache.findUnique({ where: { key: "list" } });
  const people = (list?.data ?? []) as Array<{ name: string; notionPageId: string; profileImageUrl: string | null }>;
  const missing = people.filter((person) => !person.profileImageUrl);
  console.log(`사진 없는 사람 ${missing.length}명: ${missing.map((p) => p.name).join(", ")}`);
  if (!missing.length) return;
  // 확인 기록을 지워 바로 다시 확인하게 한다.
  const probe = await prisma.peopleCache.findUnique({ where: { key: PROBE_KEY } });
  const probes = { ...((probe?.data ?? {}) as Record<string, unknown>) };
  missing.forEach((person) => delete probes[person.notionPageId]);
  await prisma.peopleCache.update({ where: { key: PROBE_KEY }, data: { data: probes as object } });
  const candidates = missing.map((person) => ({
    notionPageId: person.notionPageId,
    name: person.name,
    lastEditedTime: "",
    hasImageUrl: false,
  }));
  // 한 번에 5명까지 올린다. 처리된(기록이 생긴) 사람은 다음 차례에서 뺀다.
  let left = candidates;
  for (let round = 0; left.length && round < 10; round++) {
    await syncProfileImages(left);
    const after = (await prisma.peopleCache.findUnique({ where: { key: PROBE_KEY } }))?.data as Record<string, { failed?: boolean }>;
    left = left.filter((c) => !after[c.notionPageId]);
  }
  console.log(left.length ? `남은 사람: ${left.map((c) => c.name).join(", ")}` : "모두 처리했습니다.");
}

main().finally(() => prisma.$disconnect());
