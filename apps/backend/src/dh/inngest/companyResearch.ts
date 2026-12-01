import { NonRetriableError } from "inngest";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { enqueueResearchTask } from "@/dh/lib/listup/tasks";
import type { ResultRef } from "@/dh/lib/listup/types";
import { LocalTaskReporter } from "@/dh/lib/listup/localObservability";
import { LlmLimitExceededError } from "@/dh/lib/listup/aiUsage";
import { notifyWorker } from "@/dh/inngest/client";
import {
  runStructuredOutput,
  runWebSearch,
  type WebSearchResult,
} from "@/dh/lib/listup/gemini";

const CLAIM_CATEGORIES = [
  "product_service",
  "target_customer",
  "revenue_model",
  "user_journey",
  // operations(운영 방식)는 정의가 애매해 보류. DB enum에는 남아 있어 다시 넣으면 된다.
  "recent_change",
  "public_challenge",
] as const;

type ClaimCategory = (typeof CLAIM_CATEGORIES)[number];

// 검색으로 채우는 항목. 이 넷이 1단계(검색 없는 페이지)에서 모두 차면 검색하지 않는다.
// 관련 기사(recent_change)는 메일 초안의 "제안 동기"가 근거로 쓰므로 넣는다. 공개된 과제는 어느 초안
// 지시문에도 쓰이지 않아 검색 비용을 쓰지 않는다.
export const SEARCHED_CATEGORIES = [
  "product_service",
  "target_customer",
  "revenue_model",
  "recent_change",
] as const satisfies readonly ClaimCategory[];

// 근거 있는 항목이 0건일 때. 다시 돌려도 결과가 같아서 Inngest가 재시도하지 않게 한다.
export const NO_PUBLIC_INFORMATION_MESSAGE =
  "공개 자료에서 근거 있는 기업 정보를 찾지 못했습니다. 홈페이지 주소를 확인한 뒤 다시 조사해주세요.";

type CompanyIdentity = {
  name: string;
  legalName: string | null;
  aliases: string[];
  websiteUrl: string | null;
};
type FetchedPage = {
  url: string;
  title: string | null;
  publishedAt: string | null;
  text: string;
  entityMatched: boolean;
  // 근거(evidence)에 남길 출처 이름
  sourceKey: string;
};
type DiscoveryEvidence = {
  url: string;
  sourceKey: string;
  title: string | null;
  excerpt: string | null;
  publishedAt: Date | null;
};
type ExtractedClaim = {
  category: ClaimCategory;
  content: string;
  pageIndex: number;
  quote: string;
};

const categoryLabels: Record<ClaimCategory, string> = {
  product_service: "제품·서비스",
  target_customer: "주요 고객",
  revenue_model: "수익 모델",
  user_journey: "사용자 여정",
  recent_change: "관련 기사",
  public_challenge: "공개된 과제",
};

function textFromHtml(value: string) {
  return value
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function companyNames(company: CompanyIdentity) {
  return [company.name, company.legalName, ...company.aliases]
    .filter((name): name is string => Boolean(name?.trim()))
    .map((name) => name.trim());
}

// 띄어쓰기·기호 차이("어니스트 플라워" ↔ "어니스트플라워")로 같은 기업을 놓치지 않게 비교한다.
const squash = (value: string) => value.toLocaleLowerCase().replace(/[\s\-_.·]/g, "");

export function hasCompanyName(text: string, names: string[]) {
  const haystack = squash(text);
  return names.some((name) => haystack.includes(squash(name)));
}

// 이름이 한 번 스치듯 나오는 페이지(기관 공지 목록, 채용 사이트 목록 등)는 빼고, 제목에 있거나 본문에 2번 이상 나오는 페이지만 쓴다.
// ponytail: 횟수 기준 휴리스틱. 무관한 페이지가 계속 섞이면 모델 판정으로 바꾸기.
export function isAboutCompany(title: string | null, text: string, names: string[]) {
  if (title && hasCompanyName(title, names)) return true;
  const haystack = squash(text);
  return names.some((name) => {
    const needle = squash(name);
    return needle.length > 0 && haystack.split(needle).length - 1 >= 2;
  });
}

function canonicalDomain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

function isHomepage(url: string) {
  try {
    return new URL(url).pathname === "/";
  } catch {
    return false;
  }
}

export function selectResearchUrls(
  existingWebsiteUrl: string | null,
  searchResults: WebSearchResult[],
) {
  return [
    ...(existingWebsiteUrl && isHttpUrl(existingWebsiteUrl)
      ? [existingWebsiteUrl]
      : []),
    ...searchResults.flatMap((result) => result.sourceUrls),
  ]
    .filter((url, index, urls) => isHttpUrl(url) && urls.indexOf(url) === index)
    .slice(0, 6);
}

// ponytail: 흔한 메타 태그만 본다(속성 순서가 property → content인 경우). 날짜가 자주 빠지면 JSON-LD datePublished도 읽기.
export function publishedAtFromHtml(html: string) {
  return (
    html.match(
      /<meta[^>]+(?:property|name|itemprop)=["'](?:article:published_time|og:published_time|datePublished|pubdate|date)["'][^>]*content=["']([^"']+)["']/i,
    )?.[1] ?? null
  );
}

async function fetchHtml(url: string) {
  // 국내 언론사 일부가 봇 UA를 403으로 막아서 일반 브라우저 헤더로 요청한다.
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${response.url || url}`);
  // Gemini 인용 URL은 만료되는 중계 링크(grounding-api-redirect)라 리다이렉트 후 실제 주소를 쓴다.
  return { url: response.url || url, html: (await response.text()).slice(0, 120_000) };
}

function pageFromHtml(url: string, html: string, names: string[], sourceKey: string): FetchedPage {
  const titleHtml = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const title = titleHtml ? textFromHtml(titleHtml).slice(0, 500) : null;
  const text = textFromHtml(html).slice(0, 24_000);
  return {
    url,
    title,
    publishedAt: publishedAtFromHtml(html),
    text,
    entityMatched: isAboutCompany(title, text, names),
    sourceKey,
  };
}

async function fetchPage(url: string, names: string[], sourceKey: string) {
  const fetched = await fetchHtml(url);
  return pageFromHtml(fetched.url, fetched.html, names, sourceKey);
}

// 회사·서비스·가격·고객 소개로 보이는 링크. 경로나 링크 글자 중 하나에 있으면 고른다.
const INFO_LINK =
  /about|company|intro|service|product|solution|pricing|price|plan|customer|client|case|portfolio|회사|소개|서비스|제품|솔루션|요금|가격|고객|사례|도입/i;

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 홈페이지 첫 화면에서 같은 도메인의 회사·서비스·가격·고객 소개 페이지를 최대 limit개 고른다. */
export function homepageInfoLinks(html: string, pageUrl: string, limit = 3) {
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    return [];
  }
  const host = base.hostname.replace(/^www\./i, "").toLowerCase();
  const found: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL;
    try {
      url = new URL(match[1]!, base);
    } catch {
      continue;
    }
    url.hash = "";
    if (
      !/^https?:$/.test(url.protocol) ||
      url.hostname.replace(/^www\./i, "").toLowerCase() !== host ||
      url.pathname === "/" ||
      /\.(pdf|jpe?g|png|gif|svg|webp|zip|mp4)$/i.test(url.pathname)
    )
      continue;
    if (!INFO_LINK.test(safeDecode(url.pathname)) && !INFO_LINK.test(textFromHtml(match[2] ?? "")))
      continue;
    const href = url.toString();
    if (href !== base.toString() && !found.includes(href)) found.push(href);
    if (found.length >= limit) break;
  }
  return found;
}

/**
 * 검색 없이 읽을 수 있는 페이지: 수집 때 저장한 소개 글, 수집 출처 기사, 홈페이지와 그 하위 소개 페이지.
 * TIPS 상세 페이지는 자바스크립트로만 그려져 내려받아도 본문이 없으므로 저장된 소개 글만 쓴다.
 */
async function knownPages(
  websiteUrl: string | null,
  discovery: DiscoveryEvidence[],
  names: string[],
) {
  const summaries: FetchedPage[] = discovery.flatMap((evidence) =>
    evidence.excerpt?.trim()
      ? [
          {
            url: evidence.url,
            // 수집 소개 글은 이 회사에 대한 글이므로 제목에 회사 이름을 둬 인용 검증을 통과시킨다.
            title: names[0] ?? evidence.title,
            publishedAt: evidence.publishedAt?.toISOString() ?? null,
            text: evidence.excerpt.trim(),
            entityMatched: true,
            sourceKey: evidence.sourceKey,
          },
        ]
      : [],
  );
  const articleUrls = discovery
    .filter((evidence) => evidence.sourceKey !== "TIPS" && isHttpUrl(evidence.url))
    .map((evidence) => ({ url: evidence.url, sourceKey: evidence.sourceKey }));

  const fetchHomepage = async () => {
    if (!websiteUrl || !isHttpUrl(websiteUrl)) return [];
    const home = await fetchHtml(websiteUrl);
    const subpages = await Promise.allSettled(
      homepageInfoLinks(home.html, home.url).map((url) =>
        fetchPage(url, names, "Official website"),
      ),
    );
    return [
      pageFromHtml(home.url, home.html, names, "Official website"),
      ...subpages.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
    ];
  };
  const [homepage, ...articles] = await Promise.allSettled([
    fetchHomepage(),
    ...articleUrls.map((article) => fetchPage(article.url, names, article.sourceKey)),
  ]);
  const fetched = [
    ...(homepage?.status === "fulfilled" ? homepage.value : []),
    ...articles.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])),
  ];
  return {
    pages: [...summaries, ...fetched],
    attempted: summaries.length + articleUrls.length + (websiteUrl ? 1 : 0),
  };
}

export function validExtractedClaims(
  claims: ExtractedClaim[],
  pages: FetchedPage[],
  names: string[],
) {
  const seen = new Set<ClaimCategory>();
  // 모델이 공백·기호만 바꿔 인용해도 버리지 않도록 squash 후 비교한다.
  // 제목에 회사 이름이 없는 페이지(투자 포트폴리오·선정 기업 목록 기사 등)는 여러 회사를 다루므로,
  // 인용문에 이 회사 이름이 있어야 이 회사에 대한 사실로 인정한다.
  const contains = (index: number, quote: string) => {
    const page = pages[index];
    if (!page?.entityMatched || !squash(page.text).includes(squash(quote))) return false;
    return (page.title && hasCompanyName(page.title, names)) || hasCompanyName(quote, names);
  };
  return claims.flatMap((claim) => {
    if (
      !CLAIM_CATEGORIES.includes(claim.category) ||
      seen.has(claim.category) ||
      !claim.content.trim() ||
      !claim.quote.trim()
    )
      return [];
    // 인용문은 정확한데 페이지 번호만 틀리는 경우가 있어, 다른 페이지에서 찾으면 번호를 고친다.
    const pageIndex = contains(claim.pageIndex, claim.quote)
      ? claim.pageIndex
      : pages.findIndex((_, index) => contains(index, claim.quote));
    if (pageIndex === -1) return [];
    seen.add(claim.category);
    return [{ ...claim, pageIndex }];
  });
}

const categoryDefinitions: Record<ClaimCategory, string> = {
  product_service: "what the company sells — products, services, key features.",
  target_customer:
    "who buys or uses it — customer segments, plus named client/partner/MOU companies when the pages name them.",
  revenue_model:
    "how it earns money — subscription, licensing, commission, per-unit sales, pricing.",
  user_journey:
    "how customers find, adopt, and use the product, and what data that usage produces.",
  recent_change:
    "dated events in the last 12 months — launches, funding, partnerships, expansion.",
  public_challenge: "problems or goals the company has stated publicly.",
};

const BASE_CONTENT_RULE =
  "Korean. Omit the company name as subject. Noun-ending style (~ 확보, ~ 운영), under 120 characters. No filler like '~이 포함됩니다', '~하고 있습니다', '주요 ~에는'. Name specific companies, institutions, products, numbers whenever stated.";

// 카테고리별 형식 규칙은 스키마 description에 둬서 모델이 그 필드를 쓰는 순간 보게 한다.
// 예시는 가상의 이름만 쓴다. 실제 기업 예시를 넣었더니 모델이 그 문장을 quote로 베껴 검증에서 버려졌다.
const contentRules: Partial<Record<ClaimCategory, string>> = {
  product_service:
    "List named products as 'name(short description)' joined by ', ' — every name gets a description, no trailing verb. Format example (fictional): '가나페이(간편결제 앱), 가나POS(소상공인용 POS)'. Bad: '가나페이, 가나POS 제공'. Use '~ 제공' only when no product name exists.",
  target_customer:
    "Named client/partner/MOU companies first, then segments. Format example (fictional): '다라물산, 마바학교 등 수도권 소매사업자'.",
  recent_change:
    "The event only, WITHOUT any date (the date goes in eventMonth). Format example (fictional): '사아벤처스 등 3개사로부터 30억 원 규모 시리즈A 투자 유치'.",
};

const QUOTE_RULE =
  "One sentence copied character-for-character from that page's text: no rewording, no merging sentences, no added parentheses or formatting. It is checked by exact string match; a non-matching quote discards the claim.";

type CategoryExtraction = {
  found: boolean;
  content: string;
  pageIndex: number;
  quote: string;
  eventMonth?: string;
};

// 모델이 형식을 어겨도 결과가 일정하도록 규칙 중 기계적으로 고칠 수 있는 것은 코드로 맞춘다.
export function formatClaimContent(category: ClaimCategory, item: CategoryExtraction) {
  let content = item.content.trim();
  if (category === "product_service" && content.includes("(")) {
    content = content.replace(/\s*(등을?\s*)?제공(합니다|한다|함)?\.?$/, "").trim();
  }
  if (category === "recent_change") {
    content = content.replace(/^\d{4}년\s*\d{1,2}월\s*/, "");
    const month = item.eventMonth?.match(/^(\d{4})-(\d{2})$/);
    if (month) content = `${month[1]}년 ${Number(month[2])}월 ${content}`;
  }
  return content;
}

export function claimsFromExtraction(
  extracted: Partial<Record<ClaimCategory, CategoryExtraction>>,
): ExtractedClaim[] {
  return CLAIM_CATEGORIES.flatMap((category) => {
    const item = extracted[category];
    return item?.found
      ? [{ category, content: formatClaimContent(category, item), pageIndex: item.pageIndex, quote: item.quote }]
      : [];
  });
}

// 카테고리마다 required 키로 두어 모델이 모든 항목을 판단하게 한다. 근거가 없으면 found=false.
async function extractClaims(
  names: string[],
  pages: FetchedPage[],
  pageIndexOffset: number,
  categories: readonly ClaimCategory[],
  onComplete: NonNullable<Parameters<typeof runStructuredOutput>[2]>["onComplete"],
) {
  const extracted = await runStructuredOutput<{
    claims: Partial<Record<ClaimCategory, CategoryExtraction>>;
    missingInformation: string[];
  }>(
    [
      `Target company: ${names.join(" / ")}. Use only the supplied pages to create a factual Korean research report about this company only.`,
      "Some pages cover several companies (investment portfolio news, accelerator cohorts, award or selection lists). From those, use only sentences about the target company. Never report other companies' products or customers, or an investor's activity (e.g. '8개사 신규 투자'), as the target's. Each quote must be about the target company.",
      "Fill every category. Read all pages carefully before deciding a category is unsupported — facts may be indirect (pricing pages, case studies, press releases). Only when no page supports it, set found=false with empty content and quote and pageIndex -1.",
      "The report is used to design a data analysis project with this company. Prefer facts about what the company sells, to whom, how it earns money, and how users or customers use the product and generate data. Skip certifications, awards, executive biographies, and boilerplate.",
      "Every quote must be a contiguous, exact excerpt from its page. Do not infer or use outside knowledge.",
      "Categories:",
      ...categories.map((category) => `- ${category}: ${categoryDefinitions[category]}`),
      "Follow each content field's description exactly — it holds the required format for that category. Start with the fact itself, never with the company name (Bad: '가나테크는 ... 제공합니다').",
      "eventMonth (recent_change): the month the event actually happened, as YYYY-MM — not the article's publish month. Resolve relative phrases ('지난 6월', '올해 3월', '최근') against that page's publishedAt; use publishedAt's month only when the event month cannot be determined; '' when no date at all.",
      JSON.stringify(
        pages.map((page, index) => ({
          pageIndex: pageIndexOffset + index,
          url: page.url,
          title: page.title,
          publishedAt: page.publishedAt,
          text: page.text,
        })),
      ),
    ].join("\n"),
    {
      type: "object",
      additionalProperties: false,
      required: ["claims", "missingInformation"],
      properties: {
        claims: {
          type: "object",
          additionalProperties: false,
          required: [...categories],
          properties: Object.fromEntries(
            categories.map((category) => [
              category,
              // quote → eventMonth → content 순서로 근거를 먼저 쓰고 나서 요약하게 한다.
              {
                type: "object",
                additionalProperties: false,
                required: [
                  "found",
                  "pageIndex",
                  "quote",
                  ...(category === "recent_change" ? ["eventMonth"] : []),
                  "content",
                ],
                properties: {
                  found: { type: "boolean" },
                  pageIndex: { type: "integer" },
                  quote: { type: "string", description: QUOTE_RULE },
                  ...(category === "recent_change"
                    ? { eventMonth: { type: "string", description: "YYYY-MM of the event itself, or ''." } }
                    : {}),
                  content: {
                    type: "string",
                    description: [BASE_CONTENT_RULE, contentRules[category]].filter(Boolean).join(" "),
                  },
                },
              },
            ]),
          ),
        },
        missingInformation: { type: "array", items: { type: "string" } },
      },
    },
    { onComplete },
  );
  return {
    claims: claimsFromExtraction(extracted.value.claims ?? {}),
    missingInformation: (extracted.value.missingInformation ?? []).filter(
      (item): item is string => typeof item === "string" && Boolean(item.trim()),
    ),
    inputTokens: extracted.inputTokens,
    outputTokens: extracted.outputTokens,
  };
}

export function missingCategories(
  claims: Pick<ExtractedClaim, "category">[],
  categories: readonly ClaimCategory[] = CLAIM_CATEGORIES,
) {
  return categories.filter((category) => !claims.some((claim) => claim.category === category));
}

// 검색은 기업당 최대 1번이다. 빈 항목, 홈페이지(모를 때), 사람이 요청한 정보를 한 번에 묻는다.
// 관련 기사는 1~2건이면 충분하다. 쿼리 수가 곧 검색 요금이라 2개 안으로 하라고 적는다
// (모델이 지키는지는 강제할 수 없다).
export function buildGapSearch(
  company: CompanyIdentity,
  gaps: readonly ClaimCategory[],
  requestedInformation: readonly string[] = [],
) {
  return [
    "Perform one focused Korean web lookup for this company. Use at most two search queries.",
    `Company names: ${companyNames(company).join(" / ")}`,
    "Find public, cited facts for each topic below. Prefer the official homepage, pricing pages, customer case studies, and partnership/MOU press releases.",
    ...(company.websiteUrl ? [] : ["- 공식 홈페이지: the company's own official website."]),
    ...gaps.map((category) =>
      category === "recent_change"
        ? `- ${categoryLabels[category]}: one or two news articles from the last 12 months about this company — launches, funding, partnerships, expansion.`
        : `- ${categoryLabels[category]}: ${categoryDefinitions[category]}`,
    ),
    ...(requestedInformation.length
      ? [`- 요청 정보: ${requestedInformation.join("; ")}`]
      : []),
    "Use cited sources only. Do not infer facts. Keep the response concise.",
  ].join("\n");
}

function sourceRef(
  key: string,
  result: PromiseSettledResult<WebSearchResult>,
): ResultRef {
  if (result.status === "fulfilled") {
    return {
      type: "source",
      sourceKey: key,
      status: "succeeded",
      foundCount: result.value.sourceUrls.length,
      acceptedCount: 0,
      webSearchCallCount: result.value.webSearchCallCount,
      inputTokens: result.value.inputTokens,
      outputTokens: result.value.outputTokens,
    };
  }
  return {
    type: "source",
    sourceKey: key,
    status: "failed",
    foundCount: 0,
    acceptedCount: 0,
    errorMessage:
      result.reason instanceof Error
        ? result.reason.message
        : "Unknown source error",
  };
}

function savedRefs(value: unknown): ResultRef[] {
  return Array.isArray(value) ? (value as ResultRef[]) : [];
}

async function claimCompanyResearchTask(taskId: string, runId: string) {
  const task = await prisma.researchTask.findUnique({ where: { id: taskId } });
  if (!task || task.type !== "company_research") return null;
  const claim = await prisma.researchTask.updateMany({
    where: { id: taskId, status: "queued" },
    data: {
      status: "running",
      jobId: runId,
      startedAt: new Date(),
      errorCode: null,
      errorMessage: null,
      errorRetryable: null,
    },
  });
  if (claim.count) {
    if (task.pipeline === "human_review" && task.candidateId) {
      await prisma.candidate.update({
        where: { id: task.candidateId },
        data: { researchStatus: "running" },
      });
    }
    return true;
  }
  if (task.status !== "running" || task.jobId !== runId) return false;
  await prisma.researchTask.update({
    where: { id: taskId },
    data: { attempt: { increment: 1 } },
  });
  return true;
}

export async function executeCompanyResearchTask(
  taskId: string,
  runId: string,
) {
  const claimed = await claimCompanyResearchTask(taskId, runId);
  if (!claimed) return { ignored: true };
  const reporter = new LocalTaskReporter(taskId, "company_research");
  try {
    const task = await prisma.researchTask.findUniqueOrThrow({
      where: { id: taskId },
      include: { candidate: { include: { company: true } } },
    });
    if (!task.searchRunId || !task.candidate)
      throw new Error("Company research task has no candidate.");
    const legacySearchRunId = task.searchRunId;

    const company = task.candidate.company;
    const names = companyNames(company);
    const discovery = task.candidate.discoveryEvidenceIds.length
      ? await prisma.evidence.findMany({
          where: { id: { in: task.candidate.discoveryEvidenceIds } },
          select: { url: true, sourceKey: true, title: true, excerpt: true, publishedAt: true },
        })
      : [];

    // 1단계: 검색 없이 아는 페이지(수집 소개 글, 출처 기사, 홈페이지)로 먼저 추출한다.
    const known = await reporter.measure("fetch_known_pages", () =>
      knownPages(company.websiteUrl, discovery, names),
    );
    const webRefs: ResultRef[] = [
      {
        type: "source",
        sourceKey: "Known public pages",
        status: "succeeded",
        foundCount: known.attempted,
        acceptedCount: known.pages.length,
      },
    ];
    const eligiblePages = known.pages.filter((page) => page.entityMatched);
    let claims: ExtractedClaim[] = [];
    let extractedMissingInformation: string[] = [];
    let extractionRef: ResultRef | null = null;
    if (eligiblePages.length) {
      try {
        const extracted = await extractClaims(
          names,
          eligiblePages,
          0,
          CLAIM_CATEGORIES,
          (metric) => reporter.captureAiCall("claim_extraction", metric),
        );
        claims = validExtractedClaims(extracted.claims, eligiblePages, names);
        extractedMissingInformation = extracted.missingInformation;
        extractionRef = {
          type: "source",
          sourceKey: "Gemini structured extraction",
          status: "succeeded",
          foundCount: extracted.claims.length,
          acceptedCount: claims.length,
          webSearchCallCount: 0,
          inputTokens: extracted.inputTokens,
          outputTokens: extracted.outputTokens,
        };
      } catch (error) {
        await prisma.researchTask.update({
          where: { id: task.id },
          data: {
            resultRefs: [...savedRefs(task.resultRefs), ...webRefs] as Prisma.InputJsonValue,
          },
        });
        throw error;
      }
    }

    // 2단계: 검색 항목이 비었거나 사람이 정보를 요청했을 때만 검색을 1번 한다.
    // 출처 URL이 없어도 다시 부르지 않는다(같은 질문을 두 번 사는 셈이라).
    const searchGaps = missingCategories(claims, SEARCHED_CATEGORIES);
    let searchCount = 0;
    let searchFailure: unknown = null;
    if (searchGaps.length || task.requestedInformation.length) {
      searchCount = 1;
      const [search] = await Promise.allSettled([
        runWebSearch(buildGapSearch(company, searchGaps, task.requestedInformation), {
          onComplete: (metric) => reporter.captureAiCall("web_search:gap_fill", metric),
        }),
      ]);
      webRefs.push(sourceRef("Gemini Google Search: gap_fill", search!));
      if (search!.status === "rejected") {
        searchFailure = search!.reason;
      } else {
        const knownUrls = known.pages.map((page) => page.url);
        const gapUrls = selectResearchUrls(null, [search!.value])
          .filter((url) => !knownUrls.includes(url))
          .slice(0, 4);
        const gapPages = (
          await Promise.allSettled(
            gapUrls.map((url) => fetchPage(url, names, "Gemini Google Search")),
          )
        ).flatMap((result) =>
          result.status === "fulfilled" && result.value.entityMatched ? [result.value] : [],
        );
        webRefs.push({
          type: "source",
          sourceKey: "Cited public pages: gap_fill",
          status: "succeeded",
          foundCount: gapUrls.length,
          acceptedCount: gapPages.length,
        });
        // 검색으로 찾은 페이지에서는 아직 빈 항목을 모두 뽑는다(추출은 검색보다 훨씬 싸다).
        const gaps = missingCategories(claims);
        if (gapPages.length && gaps.length) {
          try {
            const extracted = await extractClaims(
              names,
              gapPages,
              eligiblePages.length,
              gaps,
              (metric) => reporter.captureAiCall("claim_extraction:gap_fill", metric),
            );
            eligiblePages.push(...gapPages);
            const added = validExtractedClaims(
              extracted.claims.filter((claim) => gaps.includes(claim.category)),
              eligiblePages,
              names,
            );
            claims = [...claims, ...added];
            extractedMissingInformation = extracted.missingInformation;
            webRefs.push({
              type: "source",
              sourceKey: "Gemini structured extraction: gap_fill",
              status: "succeeded",
              foundCount: extracted.claims.length,
              acceptedCount: added.length,
              webSearchCallCount: 0,
              inputTokens: extracted.inputTokens,
              outputTokens: extracted.outputTokens,
            });
          } catch (error) {
            webRefs.push({
              type: "source",
              sourceKey: "Gemini structured extraction: gap_fill",
              status: "failed",
              foundCount: 0,
              acceptedCount: 0,
              errorMessage: error instanceof Error ? error.message : "Unknown error",
            });
          }
        } else if (gapPages.length) {
          // 항목은 다 찼어도 공식 홈페이지 판별(아래 트랜잭션)에는 쓴다.
          eligiblePages.push(...gapPages);
        }
      }
    }

    const missingInformation = [
      ...extractedMissingInformation,
      ...missingCategories(claims).map((category) => categoryLabels[category]),
    ];
    if (!claims.length && task.requestedInformation.length) {
      missingInformation.push(...task.requestedInformation);
    }
    if (!claims.length && (searchFailure || task.pipeline === "human_review")) {
      await prisma.researchTask.update({
        where: { id: task.id },
        data: {
          resultRefs: [...savedRefs(task.resultRefs), ...webRefs] as Prisma.InputJsonValue,
        },
      });
      // 월 LLM 한도에 막혔으면 그 안내를 그대로 남긴다(재시도하지 않는 오류다).
      if (searchFailure instanceof LlmLimitExceededError) throw searchFailure;
      if (searchFailure) {
        throw new Error(
          /RESOURCE_EXHAUSTED|\b429\b/.test(String(searchFailure))
            ? "Gemini 조사 사용량 한도에 도달했습니다. 한도 복구 후 다시 조사해주세요."
            : "Gemini 웹 검색 요청이 실패했습니다. 다시 조사해주세요.",
        );
      }
      throw new NonRetriableError(NO_PUBLIC_INFORMATION_MESSAGE);
    }

    const result = await prisma.$transaction(async (tx) => {
      const running = await tx.researchTask.findUniqueOrThrow({
        where: { id: task.id },
        include: { candidate: true },
      });
      if (
        running.status !== "running" ||
        running.jobId !== runId ||
        !running.candidate
      )
        return null;

      const evidenceByClaim = new Map<number, string>();
      const sourceEvidenceIds: string[] = [];
      for (const [claimIndex, claim] of claims.entries()) {
        const page = eligiblePages[claim.pageIndex];
        if (!page) continue;
        const evidence = await tx.evidence.create({
          data: {
            companyId: company.id,
            searchRunId: task.searchRunId,
            url: page.url,
            sourceKey: page.sourceKey,
            title: page.title,
            excerpt: claim.quote,
          },
        });
        evidenceByClaim.set(claimIndex, evidence.id);
        sourceEvidenceIds.push(evidence.id);
      }
      if (!claims.length) {
        for (const page of eligiblePages) {
          const evidence = await tx.evidence.create({
            data: {
              companyId: company.id,
              searchRunId: task.searchRunId,
              url: page.url,
              sourceKey: page.sourceKey,
              title: page.title,
              excerpt: page.text.slice(0, 1_000),
            },
          });
          sourceEvidenceIds.push(evidence.id);
        }
      }

      const research = await tx.companyResearch.create({
        data: {
          companyId: company.id,
          originSearchRunId: task.searchRunId,
          taskId: task.id,
          missingInformation: [...new Set(missingInformation)].slice(0, 20),
          claims: {
            create: claims.flatMap((claim, claimIndex) => {
              const evidenceId = evidenceByClaim.get(claimIndex);
              return evidenceId
                ? [
                    {
                      category: claim.category,
                      content: claim.content.trim(),
                      basis: "reported_fact",
                      evidenceIds: [evidenceId],
                    },
                  ]
                : [];
            }),
          },
        },
      });

      await tx.candidate.update({
        where: { id: running.candidate.id },
        data: {
          currentResearchId: research.id,
          ...(task.pipeline === "human_review" ? { researchStatus: "ready" as const } : {}),
        },
      });

      const officialPage = eligiblePages.find((page) => isHomepage(page.url));
      if (officialPage) {
        const domain = canonicalDomain(officialPage.url);
        if (domain) {
          await tx.company.update({
            where: { id: company.id },
            data: { websiteUrl: officialPage.url, canonicalDomain: domain },
          });
        }
      }

      const fitTask = task.pipeline === "legacy"
        ? await enqueueResearchTask(tx, {
            searchRunId: legacySearchRunId,
            candidateId: running.candidate.id,
            parentTaskId: task.id,
            type: "fit_assessment",
            trigger: task.trigger === "userRequest" ? "userRequest" : "searchRun",
            followupPolicy: "automatic",
          })
        : null;

      const allRefs: ResultRef[] = [
        ...savedRefs(running.resultRefs),
        ...webRefs,
        ...(extractionRef ? [extractionRef] : []),
        { type: "companyResearch", id: research.id },
        ...sourceEvidenceIds.map((id) => ({
          type: "evidence" as const,
          id,
        })),
      ];
      await tx.researchTask.update({
        where: { id: task.id },
        data: {
          status: "succeeded",
          resultRefs: allRefs as Prisma.InputJsonValue,
          finishedAt: new Date(),
        },
      });
      return {
        researchId: research.id,
        claimCount: claims.length,
        fitTaskId: fitTask && !fitTask.reused ? fitTask.task.id : null,
      };
    });

    if (result?.fitTaskId) await notifyWorker(result.fitTaskId);
    const output = result ?? { ignored: true };
    reporter.finish("succeeded", {
      ...output,
      webSearches: searchCount,
      knownPageCount: known.pages.length,
      entityMatchedPageCount: eligiblePages.length,
      extractedClaimCount: claims.length,
    });
    return output;
  } catch (error) {
    reporter.finish("failed", {
      error: error instanceof Error ? error.message : "Unknown error",
    });
    throw error;
  }
}

export async function markCompanyResearchFailed(
  taskId: string,
  message: string,
) {
  const task = await prisma.researchTask.findUnique({
    where: { id: taskId },
    select: { candidateId: true, pipeline: true },
  });
  const updated = await prisma.researchTask.updateMany({
    where: { id: taskId, type: "company_research", status: "running" },
    data: {
      status: "failed",
      errorCode: /Gemini 조사 사용량 한도|LLM 사용 한도/.test(message)
        ? "AI_QUOTA_EXHAUSTED"
        : message === NO_PUBLIC_INFORMATION_MESSAGE
          ? "NO_PUBLIC_INFORMATION"
          : "SERVICE_UNAVAILABLE",
      errorMessage: message,
      errorRetryable: task?.pipeline === "human_review",
      finishedAt: new Date(),
    },
  });
  if (updated.count && task?.pipeline === "human_review" && task.candidateId) {
    await prisma.candidate.update({
      where: { id: task.candidateId },
      data: { researchStatus: "error" },
    });
  }
}

export async function queuedCompanyResearchTaskIds(
  limit = 50,
  pipeline: "legacy" | "human_review" = "legacy",
) {
  const tasks = await prisma.researchTask.findMany({
    where: {
      type: "company_research",
      pipeline,
      status: "queued",
      // 도메인 자동 제외 후보는 조사 비용을 쓰지 않는다. 복원되면 남아 있던 작업이 다시 잡힌다.
      ...(pipeline === "human_review" ? { candidate: { autoExcludedAt: null } } : {}),
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  return tasks.map((task) => task.id);
}
