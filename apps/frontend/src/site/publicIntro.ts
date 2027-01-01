import type { SiteProjectBlock } from "./content";

// 공개 소개 양식 ↔ 저장 형식(blocks) 변환. 저장 형식은 그대로 두고, 편집기만 "구역(소제목) + 본문 글" 양식으로 보여준다.
// 본문 글 문법 — 한 줄이 한 문단(블록):
//   - 항목        → 목록(list)
//   **문장**      → 줄 전체 굵게(bold) — "- **문장**"처럼 목록과 같이 쓸 수 있다
//   > 문장        → 인용(quote), PM 소회의 질문에 쓴다
//   https://…     → 그 줄에 주소만 있으면 이미지
//   ```mermaid ~ ``` → 다이어그램(여러 줄)
//   \문장         → 위 기호를 글자 그대로 쓰고 싶을 때(맨 앞 \ 는 지워진다)
// "1. "·"주제 1." 같은 번호는 특별한 문법이 아니라 글자 그대로 남는다(기존 소개들이 그렇게 써 있다).

export type IntroSection = { title: string; body: string };

// required: 채워야 승인 요청. basic: 비워도 되지만 늘 보이는 기본 구역(빼지 않는다). 둘 다 아니면 "구역 추가"로 넣고 뺀다.
type SectionGuide = { title: string; required?: true; basic?: true; guide: string; placeholder: string };

// 홈페이지 기존 소개 26건에서 뽑은 양식. 기본 순서는 실제 소개들의 순서(로드맵은 프로젝트 소개 바로 다음).
export const TEMPLATE: SectionGuide[] = [
  {
    title: "프로젝트 소개",
    required: true,
    guide: "어떤 서비스에서 무엇을 했는지 2~3문장으로 써 주세요.",
    placeholder:
      "투자자가 기업의 기술 정보를 신속하게 파악할 수 있도록, AI를 활용하여 기술 및 기업 데이터를 체계적으로 구조화하는 프로세스를 구축하고자 했습니다. 파편화된 기술 정보를 명확하게 요약하고 정제하는 LLM 기반의 파이프라인을 설계하였습니다.\n\n**세부 목표:**\n\n**1. 국가 R&D 과제 요약**\n\n1-1. 기술·산업 분류 체계 재설계\n\n1-2. 요약 파이프라인 구축\n\n**2. 기업 정보 요약**",
  },
  {
    title: "로드맵",
    basic: true,
    guide: "주차별 일정 이미지 한 장이면 충분해요. 이미지 주소를 한 줄에 붙여 넣으세요.",
    placeholder: "https://…/roadmap.png",
  },
  {
    title: "진행 프로세스",
    required: true,
    guide: "세부 목표마다 한두 문장 요약과 한 일을 목록으로 적어요.",
    placeholder:
      "**주제 1. 국가 R&D 과제 요약**\n\n국가 R&D 과제 원문은 복잡한 전문용어와 긴 문장으로 투자자가 한 눈에 이해하기 어렵다. 이에 과제 원문을 구조화된 요약으로 변환하는 파이프라인을 설계하였다.\n\n**주제 1-1. 기술·산업 분류 체계 재설계**\n\n- 기존 더브이씨의 분류 체계를 확장, 기술 37개, 산업 23개의 분류 체계를 새롭게 정의하였다.\n- 원문 기반으로 분류 후보를 선정하고, 근거를 검증하여 최대 2개까지의 분류를 확정하는 복수 태깅 로직을 마련하였다.",
  },
  {
    title: "성과 및 인사이트",
    required: true,
    guide: "진행 프로세스의 주제 순서대로 결과와 숫자, 얻은 인사이트를 적어요. 그래프 이미지도 좋아요.",
    placeholder:
      "- 파편화된 기술 정보를 통합하여 요약 정보를 생성하는 파이프라인 구축\n- R&D 과제 및 기업명 검색이 가능한 서비스 데모 구현\n- 기존 더브이씨 분류 체계에 대한 인사이트 제시 및 새로운 분류체계 정의",
  },
  {
    title: "PM 소회",
    required: true,
    guide: "질문마다 답을 써 주세요.",
    placeholder:
      "> 더브이씨와 프로젝트를 진행하며 좋았던 점은 무엇인가요?\n- 사측에서 저희 팀을 굉장히 존중해주셨던 점이 가장 좋았습니다. 프로젝트의 자유도가 높아 다양한 아이디어와 방법론들을 시도해볼 수 있었습니다.\n\n> 프로젝트 진행 중 겪었던 가장 큰 어려움은 무엇이었나요? 이를 어떻게 해결했나요?\n- 답변\n\n> 이번 경험을 통해 어떤 인사이트나 역량을 얻으셨나요?\n- 답변",
  },
];

// "섹션 추가"로 넣는 덜 쓰이는 구역(여러 주제를 나눠 한 프로젝트용).
export const EXTRA_SECTIONS: SectionGuide[] = [
  {
    title: "주제별 세부 프로세스",
    guide: "주제가 여러 개인 프로젝트에서 주제마다 제목과 한 일을 목록으로 자세히 적어요.",
    placeholder: "**주제 2-1. 뉴스 데이터 전처리**\n\n- 회사명이 일반어인 케이스를 선별하여, 회사와 무관한 뉴스를 필터링하였다.",
  },
  {
    title: "프로젝트별 성과",
    guide: "주제마다 제목 아래 결과와 숫자를 목록으로 적어요.",
    placeholder: "**주제 1. 국가 R&D 과제 요약**\n\n- R&D 과제 및 기업명 검색이 가능한 서비스 데모 구현",
  },
  {
    title: "참고문헌",
    guide: "참고한 논문·자료를 한 줄에 하나씩 목록으로 적어요.",
    placeholder: "- 저자, 제목, 학회/저널, 연도",
  },
];

export const guideFor = (title: string) => [...TEMPLATE, ...EXTRA_SECTIONS].find((s) => s.title === title);

// 옛 소개는 성과를 "주제별 세부 프로세스"와 짝인 "프로젝트별 성과"에 적었다 — 그것도 성과 구역으로 친다.
const fits = (sectionTitle: string, templateTitle: string) =>
  sectionTitle === templateTitle || (templateTitle === "성과 및 인사이트" && sectionTitle === "프로젝트별 성과");

const isUrl = (s: string) => /^https?:\/\/\S+$/.test(s);
// 굵게 표시와 헷갈릴 글자는 맨 앞에 \ 를 붙여 글자 그대로 둔다.
const inner = (text: string, bold?: true) =>
  bold ? `**${text}**` : /^\\|^\*\*.+\*\*$|^```mermaid$/.test(text) ? `\\${text}` : text;

function blockLine(block: SiteProjectBlock): string {
  if (block.type === "image") return block.url;
  if (block.type === "mermaid") return `\`\`\`mermaid\n${block.code}\n\`\`\``;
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
  let code: string[] | null = null; // 다이어그램 코드 안이면 모으는 줄
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (code) {
      if (line !== "```") code.push(raw);
      else {
        blocks.push({ type: "mermaid", code: code.join("\n") });
        code = null;
      }
      continue;
    }
    if (line === "```mermaid") {
      code = [];
      continue;
    }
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

/** 편집기를 열 때: 내용이 없으면 기본 양식 전체, 있으면 빠진 필수·기본 구역(로드맵)만 양식 순서 자리에 끼운다. */
export function withTemplate(sections: IntroSection[]): IntroSection[] {
  const filled = sections.filter((s) => s.body.trim());
  if (!filled.length) return TEMPLATE.map((t) => ({ title: t.title, body: sections.find((s) => s.title === t.title)?.body ?? "" }));
  const out = [...sections];
  TEMPLATE.forEach((t, ti) => {
    if (!(t.required || t.basic) || out.some((s) => fits(s.title, t.title))) return;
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
    if (!sections.some((s) => fits(s.title, t.title) && textToBody(s.body).length)) problems.push(`"${t.title}" 구역을 채워 주세요.`);
  }
  // 세부 목표는 필수. 양식대로 나뉘는 프로젝트 소개만 본다(나뉘지 않는 옛 글은 본문 칸 하나라 고칠 수 없다).
  const intro = sections.find((s) => s.title === "프로젝트 소개");
  const goals = intro ? splitSection(intro.title, intro.body) : null;
  if (goals && !goals.items.some((i) => i.title.trim())) problems.push('"세부 목표"를 하나 이상 써 주세요.');
  if (sections.some((s) => !s.title.trim() && s.body.trim())) problems.push("이름 없는 구역이 있어요. 구역 이름을 적어 주세요.");
  // PM 소회는 질문마다 미리 채워 두므로, 답을 안 쓴 질문이 그대로 공개되지 않게 막는다.
  const pm = textToBody(sections.find((s) => s.title === "PM 소회")?.body ?? "");
  const isQuote = (b: SiteProjectBlock | undefined) => b?.type === "text" && !!b.quote;
  if (pm.some((b, i) => isQuote(b) && (!pm[i + 1] || isQuote(pm[i + 1]))))
    problems.push('"PM 소회"에 답을 안 쓴 질문이 있어요.');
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

// ---------- 구역을 항목 블록으로 나눠 쓰기 ----------
// 본문이 "줄글 + [제목 줄 + 설명]…" 모양인 구역은 항목마다 제목 칸·설명 칸을 따로 둔다(편집기 화면만 그렇고 저장 형식은 그대로).
//   프로젝트 소개: 소개 줄글 → "세부 목표:" → [굵은 목표 제목 + 설명]…
//   진행 프로세스·주제별 세부 프로세스·성과 및 인사이트·프로젝트별 성과: [굵은 "주제 N." 제목 + 문단·목록·이미지]…
//   PM 소회: [인용으로 쓴 질문 + 답]…
// 나눴다 다시 합친 글이 원래와 다르면(양식과 다르게 쓴 옛 소개) 나누지 않고 본문 칸 하나로 고친다 — 내용을 잃지 않는다.

export type ItemsSpec = {
  /** 제목 줄 모양: 굵은 문단 또는 인용 */
  title: "bold" | "quote";
  /** 항목 이름(버튼·칸 머리): "세부 목표", "주제", "질문" */
  noun: string;
  titlePlaceholder: string;
  /** 하위 번호(1-1.) 항목 제목 예시 */
  subPlaceholder?: string;
  /** 하위 항목 이름("하위 목표", "하위 주제"). 있으면 번호 붙는 항목 아래에 하위 항목을 더할 수 있다. */
  subNoun?: string;
  /** 항목을 구역 카드와 따로 된 필수 카드로 보인다(프로젝트 소개 → "세부 목표"). 저장은 구역 본문 안 그대로. */
  itemsCard?: { title: string; guide: string };
  /** 번호 붙는 항목에 설명 칸을 두지 않는다(제목만, 설명은 하위 항목에). 이미 쓴 설명이 있으면 보인다. */
  topTitleOnly?: true;
  bodyPlaceholder: string;
  /** 첫 항목 앞에 붙는 굵은 줄("세부 목표:"). 새로 쓸 때만 넣고, 옛 소개에 없으면 그대로 없다. */
  header?: string;
  /** 항목 앞 줄글 칸 이름. 없으면 줄글이 있을 때만 보인다. */
  lead?: { label: string; placeholder: string };
  /** 빈 구역을 열 때 미리 채울 항목 제목 */
  starters?: string[];
  /** 항목(질문)이 정해져 있다: 제목을 고치거나 항목을 더하고 빼고 옮길 수 없다(PM 소회 — fixPm). */
  fixed?: true;
  /** 맨 아래에 번호 없는 카드(level 0, 예: "[추가 분석]")를 더할 수 있다. 세부 목표를 따라갈 때도 맨 뒤에 남는다(syncProcess). */
  plainCards?: true;
  /** 자동 번호 모양: "주제 1." → { word: "주제", gap: " " }, "1." → { word: "", gap: "" }. 없으면 번호를 달지 않는다. */
  number?: NumberStyle;
  /** 하위 번호(1-1.) 제목을 굵지 않은 줄로 쓴다(프로젝트 소개의 세부 목표 아래 줄). */
  subPlain?: true;
};
export type NumberStyle = { word: string; gap: string };

const TOPIC: Omit<ItemsSpec, "bodyPlaceholder"> = {
  title: "bold",
  noun: "주제",
  titlePlaceholder: "예: 주제 1. 국가 R&D 과제 요약",
  subPlaceholder: "예: 뉴스 데이터 전처리",
  subNoun: "하위 주제",
  number: { word: "주제", gap: " " },
};
export const SECTION_ITEMS: Record<string, ItemsSpec> = {
  "프로젝트 소개": {
    title: "bold",
    noun: "세부 목표",
    titlePlaceholder: "예: 1. 국가 R&D 과제 요약",
    subPlaceholder: "예: 기술·산업 분류 체계 재설계",
    subNoun: "하위 목표",
    itemsCard: {
      title: "세부 목표",
      guide: "목표마다 제목을 쓰고, 필요하면 하위 목표를 더해요. 진행 프로세스가 이 구조대로 채워져요.",
    },
    topTitleOnly: true,
    bodyPlaceholder: "목표를 한두 문장으로",
    header: "세부 목표:",
    number: { word: "", gap: "" },
    subPlain: true,
    lead: {
      label: "소개",
      placeholder:
        "투자자가 기업의 기술 정보를 신속하게 파악할 수 있도록, AI를 활용하여 기술 및 기업 데이터를 체계적으로 구조화하는 프로세스를 구축하고자 했습니다.",
    },
  },
  "진행 프로세스": {
    ...TOPIC,
    plainCards: true,
    bodyPlaceholder: "한두 문장 요약, 그 아래 한 일을 목록으로",
  },
  "주제별 세부 프로세스": {
    ...TOPIC,
    titlePlaceholder: "예: 주제 2-1. 뉴스 데이터 전처리",
    bodyPlaceholder: "한 일을 목록으로",
  },
  "성과 및 인사이트": {
    ...TOPIC,
    bodyPlaceholder: "결과와 숫자, 얻은 인사이트",
  },
  "프로젝트별 성과": { ...TOPIC, bodyPlaceholder: "결과와 숫자를 목록으로" },
  "PM 소회": {
    title: "quote",
    noun: "질문",
    titlePlaceholder: "",
    bodyPlaceholder: "답변",
    fixed: true,
  },
};

/** 이름 뒤 "과/와": 받침이 있으면 "과". 영문·숫자는 읽는 소리로 어림한다(S-OIL과, THE VC와, Frip과, ABetter와, 365mc과). */
export function withGwaWa(name: string): string {
  const t = name.trim();
  const end = t.replace(/[^0-9A-Za-z가-힣]+$/, "");
  const ch = end.slice(-1);
  if (!ch) return t;
  let batchim: boolean;
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) batchim = (code - 0xac00) % 28 !== 0;
  else if (/[0-9]/.test(ch)) batchim = "013678".includes(ch); // 영·일·삼·육·칠·팔
  else {
    const word = end.match(/[A-Za-z]+$/)![0];
    // 약자(대문자)는 글자 이름으로: 엘·엠·엔·알만 받침. 낱말은 모음·-er/-or/-ar로 끝나면 받침 없음(-le은 "블"이라 받침).
    batchim =
      word.length > 1 && word === word.toUpperCase()
        ? /[LMNR]/.test(ch)
        : /le$/i.test(word) || !(/[aeiouyw]$/i.test(word) || /(er|or|ar)$/i.test(word));
  }
  return `${t}${batchim ? "과" : "와"}`;
}

/** PM 소회 질문 넷(고정). 첫 질문만 기업명이 들어간다 — 이름이 없으면 "이 프로젝트를". */
export function pmQuestions(company: string): string[] {
  return [
    `${company.trim() ? withGwaWa(company) : "이"} 프로젝트를 진행하며 좋았던 점은 무엇인가요?`,
    "프로젝트 진행 중 겪었던 가장 큰 어려움은 무엇이었나요? 이를 어떻게 해결했나요?",
    "이번 경험을 통해 어떤 인사이트나 역량을 얻으셨나요?",
    "향후 유사한 프로젝트를 진행할 학회원들에게 전하고 싶은 조언이 있나요?",
  ];
}

/** PM 소회 첫 질문에 넣을 기업명: 한글 → 영문 → 목록 이름. */
export const pmCompany = (rec: { nameKo: string | null; nameEn: string | null; label: string }) =>
  rec.nameKo?.trim() || rec.nameEn?.trim() || splitLabel(rec.label).name;

/** 소개 본문의 PM 소회를 고정 질문으로 맞춘 기록(미리보기용 — 아직 안 고친 초안도 편집기와 같게 보인다). 바뀔 게 없으면 그대로. */
export function withFixedPm<T extends { blocks: SiteProjectBlock[]; nameKo: string | null; nameEn: string | null; label: string }>(rec: T): T {
  const sections = toSections(rec.blocks);
  const pm = sections.find((s) => s.title === "PM 소회");
  if (!pm) return rec;
  const body = fixPm(pm.body, pmCompany(rec));
  if (body === pm.body) return rec;
  return { ...rec, blocks: fromSections(sections.map((s) => (s === pm ? { ...s, body } : s))) };
}

/** PM 소회 본문을 고정 질문 넷으로 맞춘다. 답은 순서대로 옮기고, 다섯째부터의 답은 넷째 답 뒤에 붙인다.
 * 질문·답으로 나뉘지 않는 옛 본문은 그대로 둔다. */
export function fixPm(body: string, company: string): string {
  const shape = splitSection("PM 소회", body);
  if (!shape) return body;
  const answers = shape.items.map((i) => i.body.trim());
  const rest = answers.slice(4).filter(Boolean);
  const items = pmQuestions(company).map((title, i) => ({
    title,
    body: i === 3 ? [answers[3] ?? "", ...rest].filter(Boolean).join("\n\n") : (answers[i] ?? ""),
    level: 1 as const,
  }));
  return joinSection("PM 소회", { ...shape, items });
}

/** level 1: "주제 1.", 2: 하위 "주제 1-1.", 0: 번호 없음("[추가 분석]") */
export type ItemLevel = 0 | 1 | 2;
export type SectionItem = { title: string; body: string; level: ItemLevel };
// plainTitles: 옛 프로젝트 소개 중엔 "세부 목표:" 아래 목표를 굵게 하지 않은 문단으로 쓴 것이 있다. 그 모양 그대로 읽고 쓴다.
// numbering: 있으면 제목엔 번호를 빼고 담고, 합칠 때 순서대로 번호를 새로 단다. null이면 제목을 쓴 그대로 둔다
// (번호가 건너뛰거나 모양이 섞인 옛 소개 — 그대로 되돌릴 수 없으면 번호를 손대지 않는다).
export type SectionShape = {
  lead: string;
  header: string | null;
  items: SectionItem[];
  plainTitles?: boolean;
  numbering: NumberStyle | null;
};

const NUMBERED = /^(?:(주제|목표)(\s*))?(\d+)(?:-(\d+))?\.[ \t]+([\s\S]*)$/;
const SUB_LINE = /^\d+-\d+\.[ \t]/;
/** "주제 1. 제목" → "제목". 번호가 없으면 그대로. */
export const stripNumber = (title: string) => title.match(NUMBERED)?.[5] ?? title;

/** 항목마다 붙을 번호("주제 1.", "1-2.")를 순서대로. 번호 없는 항목은 null. */
export function itemNumbers(style: NumberStyle, items: { level: ItemLevel }[]): (string | null)[] {
  let n = 0;
  let m = 0;
  return items.map(({ level }) => {
    if (level === 0) return null;
    if (level === 1) {
      n += 1;
      m = 0;
      return `${style.word}${style.gap}${n}.`;
    }
    m += 1;
    return `${style.word}${style.gap}${Math.max(n, 1)}-${m}.`;
  });
}

const isTitleBlock = (spec: ItemsSpec, b: SiteProjectBlock) =>
  b.type === "text" && !b.list && (spec.title === "quote" ? !!b.quote : !!b.bold && !b.quote);
const isPlainLine = (b: SiteProjectBlock) => b.type === "text" && !b.list && !b.quote && !b.bold;

// 항목 묶음: 번호 붙는 항목(또는 번호 없는 항목)과 바로 뒤 하위 항목들. 옮기기·빼기는 묶음째, 하위 항목은 제 묶음 안에서만.
function groupOf(items: { level: ItemLevel }[]): { start: number; end: number }[] {
  const groups: { start: number; end: number }[] = [];
  items.forEach((item, i) => {
    if (item.level === 2 && groups.length) groups[groups.length - 1]!.end = i + 1;
    else groups.push({ start: i, end: i + 1 });
  });
  return groups;
}

/** i번째 항목을 한 칸 위(-1)·아래(1)로. 못 옮기면 null. */
export function moveItem<T extends { level: ItemLevel }>(items: T[], i: number, dir: -1 | 1): T[] | null {
  const groups = groupOf(items);
  const g = groups.findIndex((x) => i >= x.start && i < x.end);
  const group = groups[g]!;
  if (items[i]!.level === 2 && i > group.start) {
    const j = i + dir;
    if (j <= group.start || j >= group.end) return null;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  }
  const other = groups[g + dir];
  if (!other) return null;
  const [a, b] = dir < 0 ? [other, group] : [group, other];
  return [...items.slice(0, a.start), ...items.slice(b.start, b.end), ...items.slice(a.start, a.end), ...items.slice(b.end)];
}

/** i번째 항목을 빼되, 번호 붙는 항목이면 그 하위 항목도 같이 뺀다. */
export function removeItem<T extends { level: ItemLevel }>(items: T[], i: number): T[] {
  const group = groupOf(items).find((x) => x.start === i);
  return group ? [...items.slice(0, group.start), ...items.slice(group.end)] : items.filter((_, j) => j !== i);
}

/** i번째 항목 뒤에 하위 항목이 있는가 */
export const hasSubItems = (items: { level: ItemLevel }[], i: number) => items[i]?.level !== 2 && items[i + 1]?.level === 2;

/** i번째 항목 묶음 맨 끝에 하위 항목을 더한다. */
export function addSubItem<T extends { level: ItemLevel }>(items: T[], i: number, item: T): T[] {
  const group = groupOf(items).find((x) => i >= x.start && i < x.end)!;
  return [...items.slice(0, group.end), item, ...items.slice(group.end)];
}

/** 구역 본문 → 줄글 + 항목. 양식에 없는 구역이거나 그대로 되돌릴 수 없으면 null(본문 칸 하나로 고친다). */
export function splitSection(title: string, body: string): SectionShape | null {
  const spec = SECTION_ITEMS[title];
  if (!spec) return null;
  const blocks = textToBody(body);
  if (!blocks.length)
    return {
      lead: "",
      header: spec.header ?? null,
      items: (spec.starters ?? [""]).map((t) => ({
        title: t,
        body: "",
        level: 1 as const,
      })),
      numbering: spec.number ?? null,
    };
  const lead: SiteProjectBlock[] = [];
  let header: string | null = null;
  const items: { title: string; body: SiteProjectBlock[] }[] = [];
  let plainTitles = false;
  for (const block of blocks) {
    // "세부 목표:" 바로 다음 줄이 굵지 않은 문단이면 이 소개는 목표를 문단으로 쓴 것이다.
    if (header !== null && !items.length && isPlainLine(block)) plainTitles = true;
    const isSubLine =
      !!spec.subPlain && items.length > 0 && isPlainLine(block) && block.type === "text" && SUB_LINE.test(block.text);
    const isTitle = plainTitles ? isPlainLine(block) : isTitleBlock(spec, block) || isSubLine;
    if (isTitle && block.type === "text") {
      if (spec.header && header === null && !items.length && /^세부\s*목표/.test(block.text)) header = block.text;
      else items.push({ title: block.text, body: [] });
    } else if (items.length) items[items.length - 1]!.body.push(block);
    else if (header !== null)
      return null; // "세부 목표:"와 첫 목표 사이에 목록·이미지가 있다
    else lead.push(block);
  }
  const parsed = items.map((i) => {
    const match = spec.number ? i.title.match(NUMBERED) : null;
    return {
      raw: i.title,
      match,
      body: bodyToText(i.body),
      level: (match ? (match[4] ? 2 : 1) : 0) as ItemLevel,
    };
  });
  const base = {
    lead: bodyToText(lead),
    header,
    ...(plainTitles ? { plainTitles } : {}),
  };
  const original = bodyToText(blocks);
  // 번호 모양이 하나로 맞으면 번호를 떼어 자동 번호로. 다시 합쳐 원래와 같을 때만.
  const first = parsed.find((p) => p.match)?.match;
  if (first) {
    const numbering = { word: first[1] ?? "", gap: first[2] ?? "" };
    const numbered: SectionShape = {
      ...base,
      numbering,
      items: parsed.map((p) => ({
        title: p.match ? p.match[5]! : p.raw,
        body: p.body,
        level: p.level,
      })),
    };
    if (joinSection(title, numbered) === original) return numbered;
  }
  // 항목이 아직 없는 구역(줄글만 쓴 소개)은 새로 더할 항목에 번호를 단다.
  const verbatim: SectionShape = {
    ...base,
    numbering: parsed.length ? null : (spec.number ?? null),
    items: parsed.map((p) => ({ title: p.raw, body: p.body, level: p.level })),
  };
  return joinSection(title, verbatim) === original ? verbatim : null;
}

/** 줄글 + 항목 → 구역 본문. 제목도 설명도 빈 항목은 뺀다. "세부 목표:"는 내용이 있는 항목이 있을 때만 붙인다. */
export function joinSection(title: string, shape: SectionShape): string {
  const spec = SECTION_ITEMS[title];
  // 빈 항목은 빼되, 제목 없는 위 항목이라도 내용 있는 하위 항목이 있으면 남긴다(하위 번호가 엉뚱한 위 항목에 붙지 않게).
  const filled = (i: SectionItem) => !!(i.title.trim() || i.body.trim());
  const items = shape.items.filter((item, n, all) => {
    if (filled(item)) return true;
    if (item.level === 2) return false;
    for (let j = n + 1; j < all.length && all[j]!.level === 2; j++) if (filled(all[j]!)) return true;
    return false;
  });
  const numbers = shape.numbering ? itemNumbers(shape.numbering, items) : items.map(() => null);
  const titleBlock = (text: string, level: ItemLevel): SiteProjectBlock =>
    spec?.title === "quote"
      ? { type: "text", text, quote: true }
      : shape.plainTitles || (spec?.subPlain && level === 2)
        ? { type: "text", text }
        : { type: "text", text, bold: true };
  const titleText = (i: SectionItem, n: number) => [numbers[n], i.title.trim()].filter(Boolean).join(" ");
  return bodyToText([
    ...textToBody(shape.lead),
    ...(items.length && shape.header ? [{ type: "text" as const, text: shape.header, bold: true as const }] : []),
    ...items.flatMap((i, n) => {
      const text = titleText(i, n);
      return [...(text ? [titleBlock(text, i.level)] : []), ...textToBody(i.body)];
    }),
  ]);
}

/**
 * 세부 목표(프로젝트 소개) 구조대로 진행 프로세스를 다시 짠다: 목표 "1. 가"·"1-1. 나" → "주제 1. 가"·"주제 1-1. 나".
 * 설명은 같은 제목의 옛 주제에서, 없으면 아직 안 쓰인 옛 주제를 순서대로 가져온다(목표 제목을 고쳐도 설명이 따라간다).
 * 번호 없는 옛 항목("[추가 분석]")은 맨 뒤에 남긴다. 세부 목표가 번호로 나뉘지 않거나 진행 프로세스를 나눌 수 없으면 null.
 */
export function syncProcess(introBody: string, processBody: string): string | null {
  const goals = splitSection("프로젝트 소개", introBody);
  if (!goals?.numbering) return null;
  const proc: SectionShape | null = processBody.trim()
    ? splitSection("진행 프로세스", processBody)
    : { lead: "", header: null, items: [], numbering: null };
  if (!proc) return null;
  const pool = proc.items.filter((i) => i.level !== 0);
  const key = (title: string) => stripNumber(title).trim();
  const used = new Set<number>();
  const targets = goals.items.filter((g) => g.level !== 0);
  const picked = targets.map((g) => {
    const at = pool.findIndex((p, n) => !used.has(n) && key(p.title) === key(g.title) && key(g.title) !== "");
    if (at >= 0) used.add(at);
    return at;
  });
  const leftover = pool
    .map((_, n) => n)
    .filter((n) => !used.has(n) && !targets.some((g) => key(g.title) && key(g.title) === key(pool[n]!.title)));
  const items = targets.map((g, n) => {
    let at = picked[n]!;
    if (at < 0 && leftover.length) {
      at = leftover.shift()!;
      used.add(at);
    }
    return { title: g.title, level: g.level, body: at >= 0 ? pool[at]!.body : "" };
  });
  return joinSection("진행 프로세스", {
    lead: proc.lead,
    header: null,
    numbering: proc.numbering ?? SECTION_ITEMS["진행 프로세스"]!.number!,
    items: [...items, ...proc.items.filter((i) => i.level === 0)],
  });
}

/** 진행 프로세스가 이미 세부 목표 구조 그대로인가(비었으면 그대로로 본다) */
export const processFollowsGoals = (introBody: string, processBody: string) => {
  const synced = syncProcess(introBody, processBody);
  return synced !== null && (!processBody.trim() || synced === processBody);
};
