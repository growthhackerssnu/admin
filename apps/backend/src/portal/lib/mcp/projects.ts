import { prisma } from "@/lib/prisma";
import { getWhitepaperDetail, getWhitepaperList, sameNotionId, type WhitepaperBlock, type WhitepaperSummary } from "@/hr/lib/whitepapers";

// 과거 프로젝트(백서) 찾기·읽기 — MCP에서 "비슷한 과거 프로젝트에서 도움 받기"용.
// 본문은 그핵드인 백서 화면이 쓰는 캐시(hr.people_cache "whitepaper-body:*")를 그대로 읽는다(노션을 다시 부르지 않는다).

const APP = process.env.ADMIN_APP_URL ?? "https://admin.ghsnu.com";
const spans = (r?: { text: string }[]) => (r ?? []).map((s) => s.text).join("");
// 백서 "회사 소개" 표에 기업 담당자 이메일·전화가 있다 — MCP로는 연락처를 내보내지 않는다.
export const redactContacts = (text: string) =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[이메일]")
    .replace(/(?<!\d)(?:\+?82[- ]?)?0?1[016-9][- .]?\d{3,4}[- .]?\d{4}(?!\d)/g, "[전화]")
    .replace(/(?<!\d)0\d{1,2}[- .]\d{3,4}[- .]\d{4}(?!\d)/g, "[전화]");

/** 백서 블록 → 글자(제목은 #, 목록은 -, 표는 | 로). 그림은 뺀다. */
export function blocksToText(blocks: WhitepaperBlock[], depth = 0): string {
  const out: string[] = [];
  const pad = "  ".repeat(depth);
  for (const b of blocks) {
    const t = spans(b.richText);
    const prefix = { heading_1: "# ", heading_2: "## ", heading_3: "### ", heading_4: "#### ", bulleted_list_item: "- ", numbered_list_item: "1. ", to_do: b.checked ? "[x] " : "[ ] ", quote: "> ", callout: "> " }[b.type] ?? "";
    if (b.type === "table" && b.rows) out.push(...b.rows.map((row) => pad + "| " + row.map((cell) => spans(cell)).join(" | ") + " |"));
    else if (b.type === "code") out.push(pad + "```\n" + t + "\n```");
    else if (t) out.push(pad + prefix + t);
    if (b.columns) for (const col of b.columns) out.push(blocksToText(col, depth));
    if (b.children) out.push(blocksToText(b.children, depth + 1));
  }
  return out.filter(Boolean).join("\n");
}

type Indexed = { summary: WhitepaperSummary; body: string };
let index: { at: number; items: Indexed[] } | null = null;

/** 모든 백서(개요 + 저장된 본문 글자). 인스턴스마다 10분 기억한다. */
async function loadIndex(): Promise<Indexed[]> {
  if (index && Date.now() - index.at < 10 * 60 * 1000) return index.items;
  const [list, rows] = await Promise.all([
    getWhitepaperList(),
    prisma.peopleCache.findMany({ where: { key: { startsWith: "whitepaper-body:" } }, select: { key: true, data: true } }),
  ]);
  const bodies = new Map(
    rows.map((r) => {
      const blocks = (r.data as { detail?: { blocks?: WhitepaperBlock[] } } | null)?.detail?.blocks ?? [];
      return [r.key.slice("whitepaper-body:".length).replace(/-/g, ""), redactContacts(blocksToText(blocks))] as const;
    }),
  );
  const items = list.filter((w) => w.title !== "백서 템플릿").map((summary) => ({ summary, body: bodies.get(summary.notionPageId.replace(/-/g, "")) ?? "" }));
  index = { at: Date.now(), items };
  return items;
}

const people = (w: WhitepaperSummary) => ({
  pm: w.members.filter((m) => m.isPm).map((m) => `${m.name}(${m.cohort}기)`),
  members: w.members.filter((m) => !m.isPm).map((m) => `${m.name}(${m.cohort}기)`),
});
const link = (w: WhitepaperSummary) => `${APP}/dh/projects/${w.notionPageId.replace(/-/g, "")}`;

/** 주제와 겹치는 정도로 순위를 매기고(제목·한줄·분류는 3배), 전체 목록도 짧게 같이 준다 — 말이 달라도 Claude가 뜻으로 고르게. */
export async function findSimilarProjects(topic: string) {
  const items = await loadIndex();
  const words = [...new Set(topic.toLowerCase().split(/[\s,./·()]+/).filter((w) => w.length >= 2))];
  const scored = items
    .map(({ summary: w, body }) => {
      const head = [w.title, w.oneLiner ?? "", ...w.technology, ...w.industry].join(" ").toLowerCase();
      const text = body.toLowerCase();
      let score = 0;
      let snippet = "";
      for (const word of words) {
        if (head.includes(word)) score += 3;
        const at = text.indexOf(word);
        if (at >= 0) {
          score += Math.min(3, text.split(word).length - 1);
          if (!snippet) snippet = body.slice(Math.max(0, at - 80), at + 160).replace(/\s+/g, " ");
        }
      }
      return { w, score, snippet };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  return {
    matches: scored.map(({ w, score, snippet }) => ({
      id: w.notionPageId,
      title: w.title,
      quarter: w.quarter,
      oneLiner: w.oneLiner,
      technology: w.technology,
      industry: w.industry,
      ...people(w),
      score,
      snippet: snippet || null,
      url: link(w),
    })),
    allProjects: items.map(({ summary: w }) => ({ id: w.notionPageId, title: w.title, quarter: w.quarter, oneLiner: w.oneLiner, tags: [...w.technology, ...w.industry] })),
  };
}

/** 백서 하나 전체(문제·데이터·방법·결과·참여자). id 또는 제목 일부로 찾는다. */
export async function getProjectWhitepaper(idOrTitle: string) {
  const items = await loadIndex();
  const q = idOrTitle.trim().toLowerCase();
  const hit =
    items.find(({ summary: w }) => sameNotionId(w.notionPageId, idOrTitle.trim())) ??
    items.find(({ summary: w }) => w.title.toLowerCase() === q) ??
    items.find(({ summary: w }) => w.title.toLowerCase().includes(q));
  if (!hit) return { found: false, message: `'${idOrTitle}' 프로젝트를 찾지 못했습니다. find_similar_projects의 allProjects에서 id를 고르세요.` };
  const w = hit.summary;
  const detail = hit.body ? null : await getWhitepaperDetail(w).catch(() => null);
  const body = hit.body || (detail ? redactContacts(blocksToText(detail.blocks)) : "");
  return {
    found: true,
    id: w.notionPageId,
    title: w.title,
    quarter: w.quarter,
    oneLiner: w.oneLiner,
    technology: w.technology,
    industry: w.industry,
    ...people(w),
    url: link(w),
    whitepaper: body.slice(0, 40_000) || "(본문이 아직 없습니다)",
  };
}
