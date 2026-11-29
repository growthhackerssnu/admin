// 노션 "프로젝트 수주 현황" → 컨택(dh.engagements) 가져오기. 10분마다 도는 동기화(syncFromNotion)와 같은 코드다.
//
// 기본은 dry-run(DB·노션을 읽기만 하고 만들/이을 것을 보여 준다). 실제로 쓰려면 --apply.
// --snapshot <json>을 주면 노션 대신 저장해 둔 스냅샷({ rows: [...] })을 읽는다(노션 접근 없이 확인할 때).
// 스냅샷으로 --apply하면 앱 쪽만 쓰고 노션에는 쓰지 않는다.
//   npx dotenv -e .env.local -- tsx scripts/dh/importNotionPipeline.ts --snapshot /path/notion_dh_pipeline.json
//   npx dotenv -e .env.local -- tsx scripts/dh/importNotionPipeline.ts --apply
import { readFileSync } from "node:fs";
import { PrismaClient } from "@/generated/prisma";
import { syncFromNotion } from "@/dh/lib/crm/notionPipeline";

const prisma = new PrismaClient();
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const snapshotPath = args.includes("--snapshot") ? args[args.indexOf("--snapshot") + 1] : undefined;

const list = (title: string, items: string[]) => {
  console.log(`\n${title} ${items.length}`);
  for (const item of items) console.log(`  - ${item}`);
};

async function main() {
  const pages = snapshotPath ? (JSON.parse(readFileSync(snapshotPath, "utf8")) as { rows: never[] }).rows : undefined;
  const s = await syncFromNotion(prisma, { apply, pages, writeNotion: !snapshotPath, offline: Boolean(snapshotPath) });
  console.log(`${apply ? "[apply]" : "[dry-run]"} 노션 행 ${s.rows}${snapshotPath ? ` (스냅샷 ${snapshotPath})` : ""}`);
  list("건너뜀", s.skipped.map((x) => `${x.title} — ${x.reason}`));
  list("새로 만들 기업", s.companiesCreated);
  list("새로 만들 컨택", s.engagementsCreated);
  list("기존 컨택에 연결", s.engagementsLinked);
  list("앱에 반영할 변경(이미 연결된 컨택)", s.engagementsUpdated);
  console.log("\n성사 여부 → 단계");
  for (const [k, n] of Object.entries(s.stageMapping).sort()) console.log(`  ${k}: ${n}`);
  list("미팅 기록 만들기", s.meetings.created);
  list("미팅 일정 옮기기", s.meetings.moved);
  list("노션에 쓸 변경", s.notionUpdates);
  list("담당자를 노션 사람에서 못 찾아 기본 담당자(대외협력 팀장)로", s.ownersUnmatched);
  list("오류", s.errors.map((e) => `${e.title}: ${e.message}`));
  if (!apply) console.log("\n쓰지 않았습니다. 확인 후 --apply로 다시 실행하세요.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
