import { prisma } from "../../src/lib/prisma";
import { syncTipsCompanyFields } from "../../src/dh/inngest/collectTips";
import {
  TIPS_FILTERS_URL,
  TIPS_PAGE_SIZE,
  parseTipsFiltersResponse,
  parseTipsListResponse,
  tipsListUrl,
  toTipsCompany,
} from "../../src/dh/inngest/tips";

// TIPS로 들어온 기존 기업 중 홈페이지가 빈 곳에 TIPS 등록 홈페이지를 채운다.
// 매일 TIPS 수집도 같은 일을 하지만, 새 기업 유입이 일시정지면 수집이 돌지 않아 따로 한 번 돌린다.
// 실행: npx dotenv -e .env.local -- tsx scripts/dh/backfillTipsHomepages.ts
async function fetchJson(url: string) {
  const response = await fetch(url, {
    headers: { "User-Agent": "dhbot-collection/1.0" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`TIPS HTTP ${response.status}: ${url}`);
  return response.json();
}

void (async () => {
  const source = await prisma.collectionSource.findUnique({ where: { key: "tips" } });
  if (!source) throw new Error("TIPS collection source not found.");
  const filters = parseTipsFiltersResponse(await fetchJson(TIPS_FILTERS_URL));
  let total = Number.POSITIVE_INFINITY;
  let filled = 0;
  for (let page = 1; (page - 1) * TIPS_PAGE_SIZE < total; page += 1) {
    const list = parseTipsListResponse(await fetchJson(tipsListUrl(page, TIPS_PAGE_SIZE)));
    total = list.total;
    const result = await syncTipsCompanyFields(
      source.id,
      list.records.map((record) => toTipsCompany(record, filters)),
    );
    filled += result.homepagesFilled;
  }
  console.log(JSON.stringify({ homepagesFilled: filled }));
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
