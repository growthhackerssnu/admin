import type { SiteProjectBlock } from "./content";

// 공개 소개 양식 ↔ 저장 형식(blocks) 변환. 저장 형식은 그대로 두고, 편집기만 "구역(소제목) + 본문 글" 양식으로 보여준다.
// 본문 글 문법 — 한 줄이 한 문단(블록):
//   - 항목        → 목록(list)
//   **문장**      → 줄 전체 굵게(bold) — "- **문장**"처럼 목록과 같이 쓸 수 있다
//   > 문장        → 인용(quote), PM 소회의 질문에 쓴다
//   https://…     → 그 줄에 주소만 있으면 이미지
//   \문장         → 위 기호를 글자 그대로 쓰고 싶을 때(맨 앞 \ 는 지워진다)
// "1. "·"주제 1." 같은 번호는 특별한 문법이 아니라 글자 그대로 남는다(기존 소개들이 그렇게 써 있다).

export type IntroSection = { title: string; body: string };

type SectionGuide = { title: string; required?: true; guide: string; placeholder: string };

// 홈페이지 기존 소개 26건에서 뽑은 양식. 기본 순서는 실제 소개들의 순서(로드맵은 프로젝트 소개 바로 다음).
export const TEMPLATE: SectionGuide[] = [
  {
    title: "프로젝트 소개",
    required: true,
    guide: "어떤 서비스에서 무엇을 했는지 2~3문장으로 쓰고, 이어서 세부 목표를 번호로 정리해 주세요.",
    placeholder:
      "투자자가 기업의 기술 정보를 신속하게 파악할 수 있도록, AI를 활용하여 기술 및 기업 데이터를 체계적으로 구조화하는 프로세스를 구축하고자 했습니다. 파편화된 기술 정보를 명확하게 요약하고 정제하는 LLM 기반의 파이프라인을 설계하였습니다.\n\n**세부 목표:**\n\n**1. 국가 R&D 과제 요약**\n\n1-1. 기술·산업 분류 체계 재설계\n\n1-2. 요약 파이프라인 구축\n\n**2. 기업 정보 요약**",
  },
  {
    title: "로드맵",
    guide: "주차별 일정 이미지 한 장이면 충분합니다. 이미지 주소를 한 줄에 붙여 넣으세요.",
    placeholder: "https://…/roadmap.png",
  },
  {
    title: "진행 프로세스",
    required: true,
    guide: "주제마다 굵은 제목 한 줄, 한두 문장 요약, 그 아래 한 일을 목록으로 적습니다.",
    placeholder:
      "**주제 1. 국가 R&D 과제 요약**\n\n국가 R&D 과제 원문은 복잡한 전문용어와 긴 문장으로 투자자가 한 눈에 이해하기 어렵다. 이에 과제 원문을 구조화된 요약으로 변환하는 파이프라인을 설계하였다.\n\n**주제 1-1. 기술·산업 분류 체계 재설계**\n\n- 기존 더브이씨의 분류 체계를 확장, 기술 37개, 산업 23개의 분류 체계를 새롭게 정의하였다.\n- 원문 기반으로 분류 후보를 선정하고, 근거를 검증하여 최대 2개까지의 분류를 확정하는 복수 태깅 로직을 마련하였다.",
  },
  {
    title: "성과 및 인사이트",
    guide: "진행 프로세스의 주제 순서대로 결과와 숫자, 얻은 인사이트를 적습니다. 그래프 이미지도 좋습니다.",
    placeholder:
      "- 파편화된 기술 정보를 통합하여 요약 정보를 생성하는 파이프라인 구축\n- R&D 과제 및 기업명 검색이 가능한 서비스 데모 구현\n- 기존 더브이씨 분류 체계에 대한 인사이트 제시 및 새로운 분류체계 정의",
  },
  {
    title: "PM 소회",
    required: true,
    guide: "질문은 > 로 시작하는 인용, 답은 그 아래 - 목록으로 씁니다. 보통 아래 세 질문에 답합니다.",
    placeholder:
      "> 더브이씨와 프로젝트를 진행하며 좋았던 점은 무엇인가요?\n- 사측에서 저희 팀을 굉장히 존중해주셨던 점이 가장 좋았습니다. 프로젝트의 자유도가 높아 다양한 아이디어와 방법론들을 시도해볼 수 있었습니다.\n\n> 프로젝트 진행 중 겪었던 가장 큰 어려움은 무엇이었나요? 이를 어떻게 해결했나요?\n- 답변\n\n> 이번 경험을 통해 어떤 인사이트나 역량을 얻으셨나요?\n- 답변",
  },
];

// "섹션 추가"로 넣는 덜 쓰이는 구역(여러 주제를 나눠 한 프로젝트용).
export const EXTRA_SECTIONS: SectionGuide[] = [
  {
    title: "주제별 세부 프로세스",
    guide: "주제가 여러 개인 프로젝트에서 주제마다 굵은 제목과 한 일을 목록으로 자세히 적습니다.",
    placeholder: "**주제 2-1. 뉴스 데이터 전처리**\n\n- 회사명이 일반어인 케이스를 선별하여, 회사와 무관한 뉴스를 필터링하였다.",
  },
  {
    title: "프로젝트별 성과",
    guide: "주제마다 굵은 제목 아래 결과와 숫자를 목록으로 적습니다.",
    placeholder: "**주제 1. 국가 R&D 과제 요약**\n\n- R&D 과제 및 기업명 검색이 가능한 서비스 데모 구현",
  },
  {
    title: "참고문헌",
    guide: "참고한 논문·자료를 한 줄에 하나씩 목록으로 적습니다.",
    placeholder: "- 저자, 제목, 학회/저널, 연도",
  },
];

export const guideFor = (title: string) => [...TEMPLATE, ...EXTRA_SECTIONS].find((s) => s.title === title);

const isUrl = (s: string) => /^https?:\/\/\S+$/.test(s);
// 굵게 표시와 헷갈릴 글자는 맨 앞에 \ 를 붙여 글자 그대로 둔다.
const inner = (text: string, bold?: true) =>
  bold ? `**${text}**` : /^\\|^\*\*.+\*\*$/.test(text) ? `\\${text}` : text;

function blockLine(block: SiteProjectBlock): string {
  if (block.type === "image") return block.url;
  if (block.type === "heading") return `\\${block.text}`; // 구역 안에는 소제목이 오지 않는다(toSections가 나눈다)
  if (block.quote) return `> ${inner(block.text, block.bold)}`;
  if (block.list) return `- ${inner(block.text, block.bold)}`;
  const line = inner(block.text, block.bold);
  return line === block.text && (/^(- |> )/.test(line) || isUrl(line)) ? `\\${line}` : line;
}

/** 한 구역의 본문 블록 → 편집용 글. 이어지는 목록 줄은 붙이고, 나머지는 빈 줄로 띄운다. */
export function bodyToText(blocks: SiteProjectBlock[]): string {
  let out = "";
  blocks.forEach((block, i) => {
    if (block.type === "text" && !block.text) return; // 빈 문단은 화면에서도 안 보인다
    const prev = blocks[i - 1];
    const tight = out && prev?.type === "text" && prev.list && block.type === "text" && block.list;
    out += (out ? (tight ? "\n" : "\n\n") : "") + blockLine(block);
  });
  return out;
}

/** 편집용 글 → 본문 블록. */
export function textToBody(text: string): SiteProjectBlock[] {
  const blocks: SiteProjectBlock[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    if (isUrl(line.trim())) {
      blocks.push({ type: "image", url: line.trim() });
      continue;
    }
    let rest = line;
    const block: { type: "text"; text: string; bold?: true; list?: true; quote?: true } = { type: "text", text: "" };
    if (rest.startsWith("> ")) [block.quote, rest] = [true, rest.slice(2)];
    else if (rest.startsWith("- ")) [block.list, rest] = [true, rest.slice(2)];
    const bold = rest.match(/^\*\*(.+)\*\*$/);
    if (rest.startsWith("\\")) rest = rest.slice(1);
    else if (bold) [block.bold, rest] = [true, bold[1]];
    block.text = rest;
    blocks.push(block);
  }
  return blocks;
}

/** 저장된 blocks → 구역 목록. 첫 소제목 앞의 글은 "프로젝트 소개"로 넣고, 모르는 소제목도 그대로 구역이 된다. */
export function toSections(blocks: SiteProjectBlock[]): IntroSection[] {
  const groups: { title: string; blocks: SiteProjectBlock[] }[] = [];
  for (const block of blocks) {
    if (block.type === "heading") groups.push({ title: block.text, blocks: [] });
    else {
      if (!groups.length) groups.push({ title: TEMPLATE[0].title, blocks: [] });
      groups[groups.length - 1].blocks.push(block);
    }
  }
  return groups.map((g) => ({ title: g.title, body: bodyToText(g.blocks) }));
}

/** 구역 목록 → 저장할 blocks. 본문이 빈 구역은 홈페이지에 제목만 뜨지 않게 뺀다. */
export function fromSections(sections: IntroSection[]): SiteProjectBlock[] {
  return sections.flatMap((s) => {
    const body = textToBody(s.body);
    return body.length ? [{ type: "heading" as const, text: s.title.trim() }, ...body] : [];
  });
}

/** 편집기를 열 때: 내용이 없으면 기본 양식 전체, 있으면 빠진 필수 구역만 양식 순서 자리에 끼운다. */
export function withTemplate(sections: IntroSection[]): IntroSection[] {
  const filled = sections.filter((s) => s.body.trim());
  if (!filled.length) return TEMPLATE.map((t) => ({ title: t.title, body: sections.find((s) => s.title === t.title)?.body ?? "" }));
  const out = [...sections];
  TEMPLATE.forEach((t, ti) => {
    if (!t.required || out.some((s) => s.title === t.title)) return;
    const before = TEMPLATE.slice(0, ti).map((x) => x.title);
    let at = 0;
    out.forEach((s, i) => before.includes(s.title) && (at = i + 1));
    out.splice(at, 0, { title: t.title, body: "" });
  });
  return out;
}

/** 승인 요청 전에 확인할 것. 빈 배열이면 통과. */
export function introProblems(headline: string[], sections: IntroSection[]): string[] {
  const problems: string[] = [];
  if (!headline.some((h) => h.trim())) problems.push("한 줄 제목을 적어 주세요.");
  for (const t of TEMPLATE.filter((t) => t.required)) {
    const s = sections.find((x) => x.title === t.title);
    if (!s || !textToBody(s.body).length) problems.push(`"${t.title}" 구역을 채워 주세요.`);
  }
  if (sections.some((s) => !s.title.trim() && s.body.trim())) problems.push("이름 없는 구역이 있습니다. 구역 이름을 적어 주세요.");
  return problems;
}

// 목록 이름 "26-2Q Side | 더브이씨" ↔ 분기·Side·이름.
export function splitLabel(label: string) {
  const m = label.match(/^(\d{2}-\dQ)( Side)?\s*\|\s*(.*)$/);
  return m ? { quarter: m[1], side: !!m[2], name: m[3] } : { quarter: undefined, side: false, name: label };
}
export const joinLabel = (quarter: string | undefined, side: boolean, name: string) =>
  quarter ? `${quarter}${side ? " Side" : ""} | ${name}` : name;

/** 분기 선택지: 내년 4Q부터 24-1Q까지 최신순. */
export function quarterOptions(now = new Date()): string[] {
  const last = (now.getFullYear() % 100) + 1;
  const out: string[] = [];
  for (let y = last; y >= 24; y--) for (let q = 4; q >= 1; q--) out.push(`${y}-${q}Q`);
  return out;
}

const sameId = (a: string | null, b: string) => !!a && a.replace(/-/g, "") === b.replace(/-/g, "");
const nameKey = (name: string) => name.replace(/\s+/g, "").toLowerCase();

/** "기존 썸네일 쓰기"에 보일 이미지: 지금 썸네일 → 연결한 백서의 썸네일·로고 → 같은 기업(이름이 같은) 다른 프로젝트 것. 주소가 같으면 한 번만. */
export function pickThumbnails<T extends { url: string; label: string; notionPageId: string | null; names: string[] }>(
  all: T[],
  record: { notionPageId: string; nameKo: string | null; nameEn: string | null; thumbnailUrl: string | null },
): { url: string; label: string }[] {
  const linked = all.filter((c) => sameId(c.notionPageId, record.notionPageId));
  const names = new Set(
    [record.nameKo, record.nameEn, ...linked.flatMap((c) => c.names)].filter((n): n is string => !!n?.trim()).map(nameKey),
  );
  const sameCompany = all.filter((c) => !linked.includes(c) && c.names.some((n) => names.has(nameKey(n))));
  const out = new Map<string, string>();
  if (record.thumbnailUrl) out.set(record.thumbnailUrl, "지금 썸네일");
  for (const c of [...linked, ...sameCompany]) if (!out.has(c.url)) out.set(c.url, c.label);
  return [...out].map(([url, label]) => ({ url, label }));
}
