// "PwC X 인천국제공항공사"(노션 수주 현황 27-1Q 확정 행)는 기존 기업 "PWC"(프로젝트 PWC (26.4Q-S))와 같은 고객이다.
// 기업 관리의 "기업 합치기"와 같은 mergeCompanies()로 PWC에 합치고, 옛 이름은 PWC의 별칭으로 남겨
// 노션 동기화가 그 행을 다시 읽어도 PWC에 붙게 한다(matchCompany의 별칭 비교).
// 따로 된 기업이 없으면(노션이 이미 PWC에 붙였으면) 별칭만 더한다.
//
// 기본은 dry-run(읽기만 하고 옮겨질 기록 수를 보여 준다). 실제로 쓰려면 --apply.
//   npx dotenv -e .env.local -- tsx scripts/dh/mergePwcIncheon.ts
//   npx dotenv -e .env.local -- tsx scripts/dh/mergePwcIncheon.ts --apply
import { PrismaClient } from "@/generated/prisma";
import { mergeCompanies, mergedAliases, planNamedMerge, previewCompanyMerge } from "@/dh/lib/crm/merge";
import { matchCompany, nameCandidates } from "@/dh/lib/crm/notionPipelineMap";

const TARGET = "PWC";
const SOURCE = "PwC X 인천국제공항공사";
const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  const companies = await prisma.company.findMany({ select: { id: true, name: true, aliases: true } });
  const plan = planNamedMerge(companies, TARGET, SOURCE);
  console.log(`${apply ? "[apply]" : "[dry-run]"} ${SOURCE} → ${TARGET}`);
  if (plan.kind === "missing") {
    console.log(`건너뜀: ${plan.reason}`);
    process.exitCode = 1;
    return;
  }
  const { target } = plan;
  const engagements = await prisma.engagement.findMany({
    where: { companyId: target.id },
    select: { id: true, notionPageId: true, stage: true, targetQuarter: { select: { year: true, quarter: true } } },
  });
  const projects = await prisma.pastProject.findMany({ where: { companyId: target.id }, select: { title: true } });
  console.log(`대상  ${target.name} (${target.id}) 별칭 [${target.aliases.join(", ")}]`);
  console.log(`      컨택 ${engagements.map((e) => `${e.targetQuarter ? `${e.targetQuarter.year}-${e.targetQuarter.quarter}Q` : "분기 없음"} ${e.stage ?? "(대협봇)"}${e.notionPageId ? " 노션연결" : ""}`).join(", ") || "없음"}`);
  console.log(`      프로젝트 ${projects.map((p) => p.title).join(", ") || "없음"}`);

  let aliases = target.aliases;
  if (plan.kind === "merge") {
    const preview = await previewCompanyMerge(prisma, target.id, plan.source.id);
    const moved = Object.entries(preview.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(", ") || "옮길 기록 없음";
    console.log(`합치기 ${plan.source.name} (${plan.source.id}) → ${target.name}`);
    console.log(`      옮김: ${moved}`);
    console.log(`      별칭: [${preview.aliases.join(", ")}]`);
    if (preview.blockers.length) {
      console.log(`      막힘: ${preview.blockers.join(" ")}`);
      process.exitCode = 1;
      return;
    }
    aliases = preview.aliases;
    if (apply) await prisma.$transaction((tx) => mergeCompanies(tx, target.id, plan.source.id), { timeout: 30_000 });
  } else if (plan.kind === "alias") {
    aliases = mergedAliases(target, { name: SOURCE, aliases: [] });
    console.log(`"${SOURCE}" 기업은 따로 없습니다(이미 ${target.name}에 붙어 있음). 별칭만 더합니다: [${aliases.join(", ")}]`);
    if (apply) await prisma.company.update({ where: { id: target.id }, data: { aliases, version: { increment: 1 } } });
  } else console.log(`이미 ${target.name}의 이름·별칭으로 찾힙니다. 할 일 없음.`);

  // 노션 동기화의 기업 찾기(matchCompany)가 합친 뒤 그 행을 PWC로 잇는지.
  const after = companies.filter((c) => plan.kind !== "merge" || c.id !== plan.source.id).map((c) => (c.id === target.id ? { ...c, aliases } : c));
  const matched = matchCompany(nameCandidates(SOURCE), after);
  console.log(`노션 행 "${SOURCE}" → ${matched ? `${matched.name} (${matched.id})` : "못 찾음"}`);
  if (!apply && plan.kind !== "done") console.log("\n쓰지 않았습니다. 확인 후 --apply로 다시 실행하세요.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
