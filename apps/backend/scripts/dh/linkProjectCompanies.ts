// 기존 프로젝트(Notion Projects DB 행)의 "기업" relation 채우기. 한 번 돌리는 스크립트.
//
// 새 프로젝트는 createProject()가 만들 때 잇는다. 이 스크립트는 그 전에 만들어져 relation이 빈 행만 본다.
// 기업 이름: 이어진 dh.past_projects 행의 기업(이름+별칭) → 없으면 제목 "기업 (26.4Q)"의 앞부분.
// Companies DB에서 제목이 같은 페이지를 찾고, 없으면 이름만 넣어 만든다(--apply일 때만).
//
// 사용법(기본은 dry-run — Notion·DB 모두 읽기만):
//   npx dotenv -e .env.local -- tsx scripts/dh/linkProjectCompanies.ts
//   npx dotenv -e .env.local -- tsx scripts/dh/linkProjectCompanies.ts --apply
import { PrismaClient } from "@/generated/prisma";
import { callNotionRateLimited, getNotionClient } from "@/hr/lib/notion";
import { findCompanyPage, getProjectsSchema, updateProjectPage } from "@/hr/lib/projectNotion";
import { companyName } from "@/hr/lib/projectTextMatch";
import { PROPERTY, projectsDatabaseId, TEMPLATE_TITLE } from "@/hr/lib/whitepapers";

const apply = process.argv.includes("--apply");
const prisma = new PrismaClient();

type Page = { id: string; properties: Record<string, { title?: { plain_text?: string }[] }> };

async function main() {
  const { companyLink } = await getProjectsSchema();
  if (!companyLink) throw new Error("Projects DB의 '산업 분류'가 기업 relation rollup이 아니라 연결할 relation을 못 찾았습니다.");
  const notion = getNotionClient();

  const pages: Page[] = [];
  let cursor: string | undefined;
  do {
    const res = await callNotionRateLimited(() =>
      notion.databases.query({
        database_id: projectsDatabaseId(),
        filter: { property: companyLink.relation, relation: { is_empty: true } },
        start_cursor: cursor,
        page_size: 100,
      }),
    );
    pages.push(...(res.results as unknown as Page[]));
    cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined;
  } while (cursor);

  const rows = await prisma.pastProject.findMany({
    where: { notionPageId: { in: pages.map((p) => p.id) } },
    select: { notionPageId: true, company: { select: { name: true, aliases: true } } },
  });
  const byPage = new Map(rows.map((r) => [r.notionPageId, r.company]));

  // 같은 기업의 프로젝트가 여러 개면 한 번만 찾고(만들고) 재사용한다 — Notion 검색이 방금 만든 페이지를 바로 못 볼 수 있다.
  const resolved = new Map<string, Awaited<ReturnType<typeof findCompanyPage>>>();
  const counts = { linkExisting: 0, createAndLink: 0, skipped: 0 };
  const newCompanies = new Set<string>();

  for (const page of pages) {
    const title = (page.properties[PROPERTY.title]?.title ?? []).map((t) => t.plain_text ?? "").join("").trim();
    if (title === TEMPLATE_TITLE) continue;
    const company = byPage.get(page.id);
    const names = company ? [company.name, ...company.aliases] : [companyName(title)].filter(Boolean);
    const key = names[0];
    if (!key) {
      counts.skipped++;
      console.log(`- 건너뜀(기업 이름 없음): ${title || page.id}`);
      continue;
    }
    if (!resolved.has(key)) resolved.set(key, await findCompanyPage(names, apply));
    const target = resolved.get(key) ?? null;
    const created = target?.created || (!target && !apply);
    if (created) newCompanies.add(key);
    counts[created ? "createAndLink" : "linkExisting"]++;
    console.log(`${created ? "+ 새 기업 페이지" : "= 기존 기업 페이지"} ${key} ← ${title}${company ? "" : " (제목에서 기업 이름)"}`);
    if (apply && target) await updateProjectPage(page.id, { company: target });
  }

  console.log(
    `\n${apply ? "적용" : "dry-run"}: relation 빈 행 ${pages.length}개 — 기존 기업에 연결 ${counts.linkExisting}, ` +
      `새 기업 페이지로 연결 ${counts.createAndLink}(새 기업 ${newCompanies.size}개), 건너뜀 ${counts.skipped}`,
  );
  if (!apply) console.log("실제로 쓰려면 --apply를 붙여 다시 실행하세요.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
