// "(WIP)"가 붙은 기업 정리.
//   같은 이름(“(WIP)” 뺀 이름, 공백·대소문자·띄어쓰기 무시)의 기업이 있으면 → 기업 관리의 "기업 합치기"와 같은
//     mergeCompanies()로 그 기업에 합친다. WIP 이름은 별칭으로 남아 Notion 프로젝트를 다시 가져와도 같은 기업에 붙는다.
//   없으면 → "(WIP)"만 떼어 이름을 바꾸고, 옛 이름은 같은 이유로 별칭에 남긴다.
//
// 기본은 dry-run(읽기만 하고 옮겨질 기록 수를 보여 준다). 실제로 쓰려면 --apply.
//   npx dotenv -e .env.local -- tsx scripts/dh/mergeWipCompanies.ts
//   npx dotenv -e .env.local -- tsx scripts/dh/mergeWipCompanies.ts --apply
import { PrismaClient } from "@/generated/prisma";
import { mergeCompanies, previewCompanyMerge } from "@/dh/lib/crm/merge";
import { planWipCleanup } from "@/dh/lib/crm/wipCleanup";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  // 기업 수가 수천 곳 수준이라 이름만 전부 읽어 메모리에서 맞춘다.
  const companies = await prisma.company.findMany({ select: { id: true, name: true } });
  const plans = planWipCleanup(companies);
  console.log(`${apply ? "[apply]" : "[dry-run]"} "(WIP)" 기업 ${plans.length}곳\n`);

  for (const plan of plans) {
    if (plan.kind === "ambiguous") {
      console.log(`건너뜀  ${plan.source.name} — 같은 이름 기업이 여럿: ${plan.matches.map((m) => `${m.name}(${m.id})`).join(", ")}`);
      continue;
    }
    if (plan.kind === "rename") {
      console.log(`이름변경 ${plan.source.name} → ${plan.name}  (옛 이름은 별칭으로)`);
      if (apply) {
        const current = await prisma.company.findUniqueOrThrow({ where: { id: plan.source.id }, select: { aliases: true } });
        await prisma.company.update({
          where: { id: plan.source.id },
          data: { name: plan.name, aliases: [...new Set([...current.aliases, plan.source.name])], version: { increment: 1 } },
        });
      }
      continue;
    }
    const preview = await previewCompanyMerge(prisma, plan.target.id, plan.source.id);
    const moved = Object.entries(preview.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "옮길 기록 없음";
    console.log(`합치기  ${plan.source.name} (${plan.source.id}) → ${plan.target.name} (${plan.target.id})`);
    console.log(`        옮김: ${moved}`);
    console.log(`        별칭: [${preview.aliases.join(", ")}]`);
    if (preview.blockers.length) {
      console.log(`        막힘: ${preview.blockers.join(" ")}`);
      continue;
    }
    if (apply) await prisma.$transaction((tx) => mergeCompanies(tx, plan.target.id, plan.source.id), { timeout: 30_000 });
  }
  if (!apply) console.log("\n쓰지 않았습니다. 확인 후 --apply로 다시 실행하세요.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
