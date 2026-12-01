// 그핵드인 프로필을 Notion People DB에서 hr.profiles(원본)로 옮긴다. 한 번 돌리면 이후로는 DB가 원본이다.
// 이미 DB에 있는 사람은 건너뛴다(DB에서 고친 내용을 Notion 옛 값으로 덮지 않게). 전부 다시 가져오려면 --overwrite.
//   cd apps/backend && npm run profiles:import            # 없는 사람만
//   cd apps/backend && npm run profiles:import -- --overwrite
// 사람마다 본문 블록을 읽어(Careers·Activities·Projects) Notion 속도 제한 때문에 수백 명이면 몇 분 걸린다.
import { prisma } from "@/lib/prisma";
import { importProfileFromNotion, readNotionPeople } from "@/hr/lib/peopleCache";

async function main() {
  const overwrite = process.argv.includes("--overwrite");
  const { list } = await readNotionPeople();
  const existing = new Set((await prisma.profile.findMany({ select: { notionPageId: true } })).map((p) => p.notionPageId));
  const targets = overwrite ? list : list.filter((p) => !existing.has(p.notionPageId));
  console.log(`Notion ${list.length}명 · DB ${existing.size}명 · 가져올 사람 ${targets.length}명`);
  let done = 0;
  for (const person of targets) {
    try {
      await importProfileFromNotion(person.notionPageId);
      done++;
      if (done % 20 === 0) console.log(`  ${done}/${targets.length}`);
    } catch (error) {
      console.error(`  실패: ${person.cohort}기 ${person.name}`, error);
    }
  }
  console.log(`끝: ${done}/${targets.length}명 가져옴`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
