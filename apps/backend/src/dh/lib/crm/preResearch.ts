// 사전조사봇: 미팅 전에 필요한 것만(노션 "사전조사 템플릿"에서 추린 7항목) 조사해 컨택에 저장하고 노션 수주 현황 행 본문에도 쓴다.
// 돈을 아끼려고 ① 대협봇이 첫 연락 때 조사해 둔 내용·지난 프로젝트(DB, 무료)를 먼저 넣고 ② 웹 검색 한 번(검색 4~5개)으로 빈 곳만
// 채우고 ③ 검색 없는 정리 한 번으로 형식을 맞춘다. 기업당 약 $0.06~0.08. 자동 실행은 사전조사 담당자 배정 때 한 번뿐이다.
import type { Client } from "@notionhq/client";
import { prisma } from "@/lib/prisma";
import { runRequiredWebSearch, runStructuredOutput } from "@/dh/lib/listup/gemini";
import { notion } from "./notionPipeline";

export type PreResearch = {
  oneLiner: string;
  company: { founded: string | null; ceo: string | null; funding: string | null };
  service: { flow: string; features: { name: string; revenue: boolean }[]; scale: string | null };
  revenue: { source: string; note: string }[];
  ourAngle: string;
  kpis: { name: string; why: string }[];
  ideas: { title: string; kind: "DA" | "DS"; content: string; output: string; data: string }[];
  questions: string[];
  links: { title: string; url: string }[];
  sources: string[];
  /** 노션에 쓴 블록(다시 조사할 때 지운다). */
  notionBlockIds?: string[];
};

const str = { type: "string" };
const nullableStr = { type: ["string", "null"] };
const schema = {
  type: "object",
  required: ["oneLiner", "company", "service", "revenue", "ourAngle", "kpis", "ideas", "questions", "links"],
  properties: {
    oneLiner: str,
    company: { type: "object", required: ["founded", "ceo", "funding"], properties: { founded: nullableStr, ceo: nullableStr, funding: nullableStr } },
    service: {
      type: "object",
      required: ["flow", "features", "scale"],
      properties: {
        flow: str,
        features: { type: "array", items: { type: "object", required: ["name", "revenue"], properties: { name: str, revenue: { type: "boolean" } } } },
        scale: nullableStr,
      },
    },
    revenue: { type: "array", items: { type: "object", required: ["source", "note"], properties: { source: str, note: str } } },
    ourAngle: str,
    kpis: { type: "array", items: { type: "object", required: ["name", "why"], properties: { name: str, why: str } } },
    ideas: {
      type: "array",
      items: {
        type: "object",
        required: ["title", "kind", "content", "output", "data"],
        properties: { title: str, kind: { type: "string", enum: ["DA", "DS"] }, content: str, output: str, data: str },
      },
    },
    questions: { type: "array", items: str },
    links: { type: "array", items: { type: "object", required: ["title", "url"], properties: { title: str, url: str } } },
  },
};

export async function runPreResearch(engagementId: string): Promise<PreResearch> {
  const engagement = await prisma.engagement.findUniqueOrThrow({
    where: { id: engagementId },
    select: {
      notionPageId: true,
      preResearch: true,
      company: { select: { id: true, name: true, domain: true, product: true, aliases: true } },
    },
  });
  const company = engagement.company;
  const [research, past] = await Promise.all([
    prisma.companyResearch.findFirst({
      where: { companyId: company.id },
      orderBy: { createdAt: "desc" },
      select: { claims: { select: { category: true, content: true } } },
    }),
    prisma.pastProject.findMany({ where: { companyId: company.id }, select: { title: true, year: true, quarter: true, summary: true } }),
  ]);
  const known = [
    company.product && `제품: ${company.product}`,
    ...(research?.claims ?? []).map((c) => `${c.category}: ${c.content}`),
  ].filter(Boolean).join("\n");
  const pastText = past.map((p) => `${p.year ?? ""}-${p.quarter ?? ""}Q ${p.title}${p.summary ? ` (${p.summary})` : ""}`).join("\n");

  // ① 웹 검색: 이미 아는 것은 다시 찾지 않게 알려 주고, 빈 곳만.
  const search = await runRequiredWebSearch(
    `당신은 대학 데이터 분석 학회의 산학협력 미팅 준비 담당이다. 한국 기업 "${company.name}"${company.domain ? `(${company.domain})` : ""}에 대해 웹에서 확인하라.
이미 아는 것(다시 찾지 말 것):
${known || "(없음)"}

찾을 것(검색은 4~5번 이내):
1. 설립 연도, 대표 이름, 투자 유치(단계·금액·시점)
2. 서비스의 사용자 흐름과 주요 기능, 규모 지표(회원 수·MAU·거래액 등, 기준 시점과 함께)
3. 수익원(수수료·구독·광고·B2B 등)
4. 공식 홈페이지, 앱스토어·구글플레이 링크
모르는 것은 모른다고 적어라. 출처 없는 숫자는 적지 마라.`,
  );

  // ①-2 첫 검색이 링크·규모를 못 찾았으면 그것만 한 번 더(검색 1번 ≈ $0.014).
  const gaps = !/https?:\/\/|\.(com|co\.kr|kr|io|app)\b/i.test(search.text) || !/(명|만|MAU|회원|다운로드|거래액)/.test(search.text);
  const extra = gaps
    ? await runRequiredWebSearch(
        `"${company.name}" 공식 홈페이지 주소, 앱스토어·구글플레이 앱 이름과 주소, 회원 수·다운로드 수·MAU 같은 규모 숫자(기준 시점)를 찾아라. 못 찾으면 못 찾았다고 적어라.`,
      ).catch(() => null)
    : null;
  const searchText = [search.text, extra?.text].filter(Boolean).join("\n\n");
  const sourceUrls = [...new Set([...search.sourceUrls, ...(extra?.sourceUrls ?? [])])];

  // ② 정리(검색 없음): 템플릿 형식으로.
  const { value } = await runStructuredOutput<Omit<PreResearch, "sources">>(
    `대학 데이터 분석 학회(Growth Hackers)가 "${company.name}"과 산학협력 미팅 전에 볼 사전조사를 한국어로 짧게 정리하라.
학회는 데이터 분석(DA)·데이터 사이언스(DS) 프로젝트를 한 분기 동안 5~6명이 진행한다.

[이미 아는 것]
${known || "(없음)"}

[지난 프로젝트(재수주)]
${pastText || "(없음)"}

[웹 검색 결과]
${searchText}

규칙:
- oneLiner: 회사를 한 문장으로.
- company: 확인된 것만, 모르면 null.
- service.features: 3~5개, 매출과 바로 이어지면 revenue=true.
- service.scale: 숫자는 기준 시점과 함께, 없으면 null.
- revenue: 1~3개. ourAngle: 그중 우리가 데이터로 건드릴 수 있는 곳과 이유 한두 문장.
- kpis: 회사가 움직이고 싶을 핵심 지표 1~2개(지난 프로젝트가 있으면 그때 지표를 이어서).
- ideas: 정확히 2개(DA/DS), content·output·data(회사에서 받아야 할 데이터)를 각각 한 줄.
- questions: 미팅에서 확정할 질문 5개(데이터 접근 방식, 지표 책임자, 일정 등).
- links: 공식 홈페이지·앱 링크만(검색 결과에 있는 실제 주소).
- 추측은 추측이라고 쓰고, 근거 없는 숫자는 쓰지 마라.`,
    schema,
  );
  const result: PreResearch = { ...value, sources: await resolveSources(sourceUrls.slice(0, 10)) };

  const blockIds = engagement.notionPageId
    ? await writeNotion(engagement.notionPageId, result, (engagement.preResearch as PreResearch | null)?.notionBlockIds ?? []).catch((error) => {
        console.error("[pre-research] 노션 쓰기 실패", engagementId, error);
        return undefined;
      })
    : undefined;
  const saved = { ...result, ...(blockIds ? { notionBlockIds: blockIds } : {}) };
  await prisma.engagement.update({ where: { id: engagementId }, data: { preResearch: saved as never, preResearchAt: new Date() } });
  return saved;
}

// 검색 근거 주소는 구글 중계 주소(시간이 지나면 안 열림)라 실제 기사·페이지 주소로 바꾼다. 못 바꾸면 버린다.
async function resolveSources(urls: string[]): Promise<string[]> {
  const out = await Promise.all(
    urls.map(async (url) => {
      if (!url.includes("grounding-api-redirect")) return url;
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) }).catch(() => null);
      return res?.headers.get("location") ?? null;
    }),
  );
  return [...new Set(out.filter((u): u is string => Boolean(u && /^https?:\/\//.test(u))))];
}

// --- 노션 ---
const rich = (content: string) => [{ type: "text", text: { content: content.slice(0, 1900) } }];
const para = (text: string) => ({ object: "block", type: "paragraph", paragraph: { rich_text: rich(text) } });
const bullet = (text: string) => ({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: rich(text) } });
const h = (level: 2 | 3, text: string) => ({ object: "block", type: `heading_${level}`, [`heading_${level}`]: { rich_text: rich(text) } });
const linkBullet = (title: string, url: string) => ({
  object: "block",
  type: "bulleted_list_item",
  bulleted_list_item: { rich_text: [{ type: "text", text: { content: title.slice(0, 200) || url, link: { url } } }] },
});

export function notionBlocks(r: PreResearch, date: string) {
  const c = r.company;
  return [
    h(2, `사전조사 (자동 · ${date})`),
    para("사전조사봇이 웹 검색으로 정리한 초안입니다. 직접 써보고 느낀 점·서비스 사진은 사람이 채워 주세요."),
    h(3, "1. 회사 소개"),
    para(r.oneLiner),
    ...[c.founded && `설립: ${c.founded}`, c.ceo && `대표: ${c.ceo}`, c.funding && `투자: ${c.funding}`].filter((x): x is string => Boolean(x)).map(bullet),
    h(3, "2. 서비스"),
    bullet(`핵심 구조: ${r.service.flow}`),
    ...(r.service.scale ? [bullet(`규모 지표: ${r.service.scale}`)] : []),
    ...r.service.features.map((f) => bullet(`${f.name}${f.revenue ? " (수익 연결)" : ""}`)),
    h(3, "3. Business Model"),
    ...r.revenue.map((x) => bullet(`${x.source}: ${x.note}`)),
    para(`⇒ 우리가 접근 가능한 영역: ${r.ourAngle}`),
    h(3, "4. KPI"),
    ...r.kpis.map((k) => bullet(`${k.name}: ${k.why}`)),
    h(3, "5. 프로젝트 아이디어"),
    ...r.ideas.flatMap((i, n) => [
      para(`${String.fromCharCode(65 + n)}. ${i.title} (${i.kind})`),
      bullet(`프로젝트 내용: ${i.content}`),
      bullet(`예상 산출물: ${i.output}`),
      bullet(`필요 데이터: ${i.data}`),
    ]),
    h(3, "6. 미팅에서 물어볼 것"),
    ...r.questions.map(bullet),
    h(3, "7. 추가 자료"),
    ...r.links.filter((l) => /^https?:\/\//.test(l.url)).map((l) => linkBullet(l.title, l.url)),
    ...(r.sources.length ? [para(`출처 ${r.sources.length}곳(검색 결과)`), ...r.sources.map((url) => linkBullet(hostOf(url), url))] : []),
  ];
}

async function writeNotion(pageId: string, r: PreResearch, previous: string[]): Promise<string[]> {
  // 다시 조사하면 지난번에 쓴 블록을 지우고 새로 쓴다(사람이 그 아래에 쓴 내용은 건드리지 않는다).
  for (const id of previous) await notion((c: Client) => c.blocks.delete({ block_id: id })).catch(() => undefined);
  const blocks = notionBlocks(r, new Date().toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }));
  const ids: string[] = [];
  for (let i = 0; i < blocks.length; i += 90) {
    const res = await notion((c: Client) =>
      c.blocks.children.append({ block_id: pageId, children: blocks.slice(i, i + 90) as never }),
    );
    ids.push(...res.results.map((b) => b.id));
  }
  return ids;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
