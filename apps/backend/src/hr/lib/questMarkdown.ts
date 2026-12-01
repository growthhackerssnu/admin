import { readThrough } from "./dbCache";
import { getQuestContent } from "./questContent";
import { htmlToMarkdown, notebookToMarkdown } from "./questDrafts";
import { fetchQuestFile, findQuestFile } from "./quests";

// 이전 기수 퀘스트를 참고용 마크다운으로 바꾼다(읽기 화면의 "마크다운" 보기, 편집 화면의 "이전 기수 참고").
// - 구글 문서·docx·ipynb·코드: questContent.ts가 이미 바꿔 캐시해 둔 내용을 마크다운으로 옮기기만 한다(가볍다).
//   그림은 [이미지]로 바꾸고, 노트북 출력은 뺀다.
// - PDF(구글 슬라이드·시트도 PDF로 내보내 읽는다): unpdf로 글자와 글자 크기·줄 간격을 뽑아 제목·목록·문단을
//   어림으로 되살린다(pdfLinesToMarkdown). 결과는 hr.people_cache에 "quest-md:v1:<id>:<수정 시각>"로 둔다.
// - 이미지·hwp·zip은 바꾸지 않는다. 너무 크거나(20MB) 오래 걸리면(20초) 원본을 보라고 한다.

export type QuestMarkdown = { markdown: string } | { markdown: null; message: string };

export const CONVERT_FAILED = "변환하지 못했습니다 — 원본을 보세요";
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

// --- 순수 변환 ---

// 그림은 참고에 쓸모가 없고 data URI가 수 MB라 [이미지]로 바꾼다. 구글 문서 내보내기는 ![][image1] + 맨 아래 [image1]: <data:…>.
export function stripImages(md: string): string {
  return md
    .replace(/^\s*\[[^\]\n]+\]:\s*<?data:[^\n]*$/gm, "")
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)|!\[[^\]\n]*\]\[[^\]\n]*\]/g, "[이미지]")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** PDF 한 줄. size는 글자 크기, gap은 같은 쪽 앞 줄과의 세로 거리(쪽 첫 줄은 Infinity). */
export type PdfLine = { text: string; size: number; gap: number };

const escapePdf = (t: string) => t.replace(/([\\`*_[\]<])/g, "\\$1").replace(/^([#>|+])/, "\\$1");
const PAGE_NUMBER = /^[-–\s]*\d{1,3}(\s*\/\s*\d{1,3})?[-–\s]*$/;
const BULLET = /^[•◦▪●○■□▶►✓✔·∙\-–*]\s*/;
const NUMBERED = /^(\d{1,2})[.)]\s+/;
const QUESTION = /^(Q\s?\d+|문제\s*\d+|Quest\s*\d+)\b/i;
const ALL_CAPS = /^(?=.*[A-Z]{2})[A-Z0-9 &:/()\-]{4,60}$/;

function mode(values: number[]): number {
  const count = new Map<number, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

// ponytail: 글자 크기·줄 간격 어림이라 단 나누기·표·글상자가 많은 디자인 PDF는 문단 순서가 섞일 수 있다.
// 더 필요하면 LLM 정리 단계를 붙인다(@google/genai가 이미 있다).
export function pdfLinesToMarkdown(input: PdfLine[]): string {
  const lines = input.map((l) => ({ ...l, text: l.text.replace(/\s+/g, " ").trim() })).filter((l) => l.text && !PAGE_NUMBER.test(l.text));
  if (lines.length === 0) return "";
  // 본문 크기 = 글자 수로 가장 많은 크기, 보통 줄 간격 = 본문 줄 간격의 최빈값.
  const body = mode(lines.flatMap((l) => Array<number>(Math.min(l.text.length, 200)).fill(Math.round(l.size * 2) / 2)));
  const lineGap = mode(lines.filter((l) => Number.isFinite(l.gap) && Math.abs(l.size - body) < 1).map((l) => Math.round(l.gap))) || body * 1.4;

  const blocks: { kind: "p" | "li" | "h"; text: string }[] = [];
  for (const l of lines) {
    const prev = blocks[blocks.length - 1];
    const brokenOff = !Number.isFinite(l.gap) || l.gap > lineGap * 1.5;
    const text = escapePdf(l.text);
    if (l.size >= body * 1.5) blocks.push({ kind: "h", text: `## ${text}` });
    else if (l.size >= body * 1.2 || (l.text.length <= 40 && (QUESTION.test(l.text) || ALL_CAPS.test(l.text)))) blocks.push({ kind: "h", text: `### ${text}` });
    else if (BULLET.test(l.text)) blocks.push({ kind: "li", text: `- ${escapePdf(l.text.replace(BULLET, ""))}` });
    else if (NUMBERED.test(l.text)) blocks.push({ kind: "li", text: `${NUMBERED.exec(l.text)![1]}. ${escapePdf(l.text.replace(NUMBERED, ""))}` });
    else if (QUESTION.test(l.text)) blocks.push({ kind: "p", text: text.replace(QUESTION, (q) => `**${q}**`) });
    else if (prev && prev.kind !== "h" && !brokenOff) prev.text += ` ${text}`; // 줄바꿈된 문단·목록 이어 붙이기
    else blocks.push({ kind: "p", text });
  }
  return blocks
    .map((b, i) => (i === 0 ? "" : b.kind === "li" && blocks[i - 1]!.kind === "li" ? "\n" : "\n\n") + b.text)
    .join("");
}

// --- PDF → 줄 ---

type TextItem = { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean };

export async function pdfToMarkdown(data: Uint8Array): Promise<string> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const lines: PdfLine[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const { items } = await (await pdf.getPage(p)).getTextContent();
    let cur: { text: string; size: number; y: number; endX: number } | null = null;
    let lastY: number | null = null;
    const push = () => {
      if (!cur) return;
      lines.push({ text: cur.text, size: cur.size, gap: lastY === null ? Number.POSITIVE_INFINITY : Math.abs(lastY - cur.y) });
      lastY = cur.y;
      cur = null;
    };
    for (const raw of items) {
      if (!("str" in raw)) continue;
      const it = raw as TextItem;
      const [, , c = 0, d = 0, x = 0, y = 0] = it.transform;
      const size = Math.hypot(c, d) || it.height;
      if (cur && Math.abs(cur.y - y) <= Math.max(2, size * 0.5)) {
        // 같은 줄. 조각 사이가 떨어져 있으면 띄어 쓴다.
        if (x - cur.endX > size * 0.2 && !cur.text.endsWith(" ") && !it.str.startsWith(" ")) cur.text += " ";
        cur.text += it.str;
        cur.size = Math.max(cur.size, it.str.trim() ? size : 0);
        cur.endX = x + it.width;
      } else if (it.str.trim() || cur) {
        push();
        cur = { text: it.str, size: it.str.trim() ? size : 0, y, endX: x + it.width };
      }
      if (it.hasEOL) push();
    }
    push();
  }
  await pdf.destroy();
  return pdfLinesToMarkdown(lines);
}

// --- 파일 → 마크다운 ---

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms)))]).finally(() =>
    clearTimeout(timer),
  );
}

async function pdfMarkdownOf(id: string): Promise<string> {
  const res = await fetchQuestFile(id); // 구글 슬라이드·시트는 PDF로 내보내 받는다
  if (Number(res.headers.get("content-length") ?? 0) > MAX_PDF_BYTES) throw new Error("too large");
  const buffer = new Uint8Array(await res.arrayBuffer());
  if (buffer.length > MAX_PDF_BYTES) throw new Error("too large");
  return pdfToMarkdown(buffer);
}

export async function getQuestMarkdown(id: string): Promise<QuestMarkdown> {
  const content = await getQuestContent(id); // 목록에 있는 id만 통과한다
  switch (content.format) {
    case "markdown":
      return { markdown: stripImages(content.markdown) };
    case "html":
      return { markdown: stripImages(htmlToMarkdown(content.html)) };
    case "notebook":
      return { markdown: notebookToMarkdown(content.cells.map(({ kind, source }) => ({ kind, source }))) };
    case "pdf": {
      const file = await findQuestFile(id);
      try {
        const cached = await withTimeout(
          readThrough(`quest-md:v1:${file.id}:${file.modifiedTime}`, async () => ({ markdown: await pdfMarkdownOf(id) }), Number.POSITIVE_INFINITY),
          TIMEOUT_MS,
        );
        if (cached?.markdown.trim()) return { markdown: cached.markdown };
        return { markdown: null, message: "글자를 찾지 못했습니다(스캔한 PDF일 수 있습니다) — 원본을 보세요" };
      } catch (err) {
        console.error(`[quest-markdown] ${id} PDF 변환 실패`, err instanceof Error ? err.message : err);
        return { markdown: null, message: CONVERT_FAILED };
      }
    }
    default:
      return { markdown: null, message: content.format === "image" ? "그림 파일이라 마크다운으로 바꾸지 않습니다 — 원본을 보세요" : CONVERT_FAILED };
  }
}
