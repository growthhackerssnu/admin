// 프로젝트 상세에서 백서 본문(Notion 페이지 블록)을 글로 고치는 부분. 읽기(화면용)는 whitepapers.ts가 한다.
//
// 방식: 페이지 맨 위 단계 블록 하나를 마크다운 비슷한 글(대개 한 줄)로 바꿔 보여주고, 고친 글을 다시 블록으로 바꿔 쓴다.
//   # / ## / ### 제목, "- " 목록, "1. " 번호 목록, "- [ ] "/"- [x] " 할 일, "> " 인용, "!> " 콜아웃, "---" 구분선,
//   "| 칸 | 칸 |" 줄들은 표 하나(둘째 줄이 "|---|---|"면 첫 줄이 머리글), 나머지는 문단(빈 줄 = 빈 문단).
//   글자 서식은 **굵게**, *기울임*, `코드`, [글자](https://링크)만. 블록 안 줄바꿈은 <br>. 기호를 글자 그대로 쓰려면 앞에 \.
// 블록 배경·글자색(콜아웃은 아이콘까지)은 페이지 안에서 그 종류가 모두 같을 때만(백서 템플릿의 파란 제목1·초록 제목2·
// 회색 콜아웃) 그대로 이어 쓴다.
// 이 형식으로 그대로 되돌릴 수 없는 블록(이미지·열·토글·코드 블록·하위 블록이 있는 블록·하위 DB, 혼자 다른 색·아이콘인 블록,
// 밑줄·취소선·글자색·멘션이 있는 글)은 "[[보존 N · …]]" 한 줄로 보여주고 손대지 않는다. 그 줄은 지우거나 고치거나
// 순서를 바꿀 수 없다(Notion에서 고친다).
//
// 화면 편집기(WhitepaperEditor)는 이 글을 직접 다루지 않고 블록 모양(WhitepaperBlock, editUnits/unitsToSource)으로
// 주고받는다. 서버가 그 블록을 같은 글로 바꿔 비교하므로 안 고친 블록은 글이 그대로다.
//
// 쓰기: 보존 블록 사이 구간마다 앞뒤로 같은 블록은 그대로 두고, 바뀐 가운데만 새 블록을 넣은 뒤 옛 블록을 지운다
// (먼저 넣고 나중에 지워서, 중간에 실패해도 내용이 사라지지 않고 겹칠 뿐이다). 바뀐 블록에 달린 Notion 댓글은 사라진다.
import { callNotionRateLimited, getNotionClient } from "./notion";
import { convertBlock, listChildren, toSpans, type NotionBlock, type RichTextSpan, type WhitepaperBlock } from "./whitepapers";

type RichTextItem = {
  type?: string;
  plain_text?: string;
  href?: string | null;
  annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; code?: boolean; color?: string };
};

type RichTextRequest = {
  type: "text";
  text: { content: string; link: { url: string } | null };
  annotations?: { bold?: boolean; italic?: boolean; code?: boolean };
};

export type BlockRequest = { type: string; [key: string]: unknown };

// --- 블록 → 글 ---

const escapeText = (s: string) => s.replace(/[\\*`[\]]/g, "\\$&").replace(/<br>/g, "\\<br>").replace(/\n/g, "<br>");

// 되돌릴 수 없는 서식(색·밑줄·취소선·멘션·수식, 겹친 서식)이 있으면 null.
export function richTextToInline(items: unknown): string | null {
  let out = "";
  for (const t of mergeSameStyle((items ?? []) as RichTextItem[])) {
    const content = t.plain_text ?? "";
    if (!content) continue;
    const a = t.annotations ?? {};
    if (t.type !== "text" || (a.color && a.color !== "default") || a.underline || a.strikethrough) return null;
    const marks = (["bold", "italic", "code"] as const).filter((k) => a[k]);
    const href = t.href ?? null;
    if (marks.length > 1 || (href && marks.length)) return null;
    if (href) {
      if (!/^https?:\/\/[^\s()|]+$/.test(href)) return null;
      out += `[${escapeText(content)}](${href})`;
    } else if (a.code) {
      if (/[`\n|]/.test(content)) return null;
      out += `\`${content}\``;
    } else if (a.bold) out += `**${escapeText(content)}**`;
    else if (a.italic) out += `*${escapeText(content)}*`;
    else out += escapeText(content);
  }
  return out;
}

// 서식이 같은 이웃 조각은 하나로 친다("**a****b**" 대신 "**ab**"). 편집기는 같은 서식 글자를 늘 한 조각으로 돌려주므로,
// 이렇게 해야 안 고친 블록의 글이 Notion에서 읽은 것과 같다.
const styleKey = (t: RichTextItem) => {
  const a = t.annotations ?? {};
  return [t.type, t.href ?? "", a.bold, a.italic, a.code, a.underline, a.strikethrough, a.color ?? "default"].map(String).join("|");
};
function mergeSameStyle(items: RichTextItem[]): RichTextItem[] {
  const out: RichTextItem[] = [];
  for (const t of items) {
    if (!t.plain_text) continue;
    const last = out[out.length - 1];
    if (last && t.type === "text" && styleKey(last) === styleKey(t)) out[out.length - 1] = { ...last, plain_text: last.plain_text + t.plain_text };
    else out.push(t);
  }
  return out;
}

const LINE_PREFIX: Record<string, string> = {
  heading_1: "# ",
  heading_2: "## ",
  heading_3: "### ",
  bulleted_list_item: "- ",
  numbered_list_item: "1. ",
  quote: "> ",
  callout: "!> ",
};

const SEPARATOR = /^\|(\s*:?-+:?\s*\|)+\s*$/;

// 표 행들 → "| a | b |" 줄들. 칸의 |는 \|로.
function tableToText(rows: NotionBlock[], hasHeader: boolean): string | null {
  const lines: string[] = [];
  for (const row of rows) {
    if (row.type !== "table_row" || row.has_children) return null;
    const cells = ((row.table_row as { cells?: unknown[] }).cells ?? []).map(richTextToInline);
    if (cells.some((c) => c === null)) return null;
    lines.push(`| ${cells.map((c) => c!.replace(/\|/g, "\\|")).join(" | ")} |`);
    if (hasHeader && lines.length === 1) lines.push(`|${cells.map(() => "---|").join("")}`);
  }
  return lines.length ? lines.join("\n") : null;
}

// 블록 하나를 글로. 되돌릴 수 없으면 null(보존). rows는 표일 때의 행 블록, colors는 종류별로 이어 쓸 색.
export function blockToText(block: NotionBlock, colors: Record<string, string> = {}, rows?: NotionBlock[]): string | null {
  if (block.type === "divider") return "---";
  const body = (block[block.type] ?? {}) as {
    rich_text?: unknown; color?: string; is_toggleable?: boolean; checked?: boolean; has_column_header?: boolean; has_row_header?: boolean;
  };
  if (block.type === "table") return !body.has_row_header && rows ? tableToText(rows, Boolean(body.has_column_header)) : null;
  if (block.has_children || body.is_toggleable) return null;
  if ((body.color ?? "default") !== (colors[block.type] ?? "default")) return null;
  if (block.type === "callout" && JSON.stringify(calloutIcon(block)) !== (colors[CALLOUT_ICON] ?? "null")) return null;
  if (block.type !== "paragraph" && block.type !== "to_do" && !(block.type in LINE_PREFIX)) return null;
  const text = richTextToInline(body.rich_text);
  if (text === null) return null;
  if (block.type === "paragraph") return /^(#|-|>|!|\d+\.|\|)/.test(text) ? `\\${text}` : text;
  if (block.type === "to_do") return `- [${body.checked ? "x" : " "}] ${text}`;
  return `${LINE_PREFIX[block.type]}${text}`;
}

const CALLOUT_ICON = "callout:icon";
// 업로드 파일 아이콘은 만료 URL이라 다시 쓸 수 없다 — 그런 콜아웃은 보존된다.
const calloutIcon = (b: NotionBlock) => {
  const icon = ((b.callout ?? {}) as { icon?: { type?: string } | null }).icon ?? null;
  return icon?.type === "file" ? { type: "file" } : icon;
};

// 종류마다 페이지 안의 블록 색이 하나뿐이면 그 색(새로 쓰는 같은 종류 블록도 그 색). 여러 색이면 기본색.
// 콜아웃 아이콘도 같은 식으로 CALLOUT_ICON 키에 JSON으로 둔다.
export function colorsByType(blocks: NotionBlock[]): Record<string, string> {
  const seen = new Map<string, Set<string>>();
  const add = (key: string, value: string) => seen.set(key, (seen.get(key) ?? new Set()).add(value));
  for (const b of blocks) {
    const color = ((b[b.type] ?? {}) as { color?: string }).color;
    if (color) add(b.type, color);
    if (b.type === "callout") add(CALLOUT_ICON, JSON.stringify(calloutIcon(b)));
  }
  if (seen.get(CALLOUT_ICON)?.has(JSON.stringify({ type: "file" }))) seen.delete(CALLOUT_ICON);
  return Object.fromEntries([...seen].filter(([, c]) => c.size === 1).map(([type, c]) => [type, [...c][0]!]));
}

const KEPT_LABEL: Record<string, string> = {
  image: "이미지", table: "표", column_list: "단 나누기", toggle: "토글", callout: "콜아웃", code: "코드 블록",
  bookmark: "북마크", embed: "임베드", file: "파일", pdf: "PDF", video: "동영상", child_page: "하위 페이지",
  child_database: "데이터베이스", synced_block: "동기화 블록", table_of_contents: "목차", equation: "수식",
  paragraph: "문단", heading_1: "제목", heading_2: "제목", heading_3: "제목", bulleted_list_item: "목록",
  numbered_list_item: "번호 목록", to_do: "할 일", quote: "인용", unsupported: "노션 전용 블록",
};

export const PLACEHOLDER = /^\[\[보존 \d+ · /;

function placeholder(block: NotionBlock, n: number): string {
  const body = (block[block.type] ?? {}) as { rich_text?: { plain_text?: string }[]; title?: string };
  const raw = (body.rich_text ?? []).map((t) => t.plain_text ?? "").join("") || body.title || "";
  const preview = raw.replace(/\s+/g, " ").replace(/]]/g, "] ]").trim();
  const label = KEPT_LABEL[block.type] ?? block.type;
  return `[[보존 ${n} · ${label}${preview ? ` · ${preview.length > 30 ? `${preview.slice(0, 30)}…` : preview}` : ""}]]`;
}

// 블록 하나 = 한 단위(text). 표만 여러 줄이다.
export type SourceUnit = { id: string; text: string; kept: boolean };

// tableRows: 표 블록 id → 행 블록.
export function blocksToSource(blocks: NotionBlock[], tableRows: Record<string, NotionBlock[]> = {}): SourceUnit[] {
  const colors = colorsByType(blocks);
  let n = 0;
  return blocks.map((block, i) => {
    let text = blockToText(block, colors, tableRows[block.id]);
    // 바로 붙은 두 표는 글에서 한 표로 합쳐지므로 뒤 표는 보존한다.
    if (block.type === "table" && blocks[i - 1]?.type === "table") text = null;
    return text === null ? { id: block.id, text: placeholder(block, ++n), kept: true } : { id: block.id, text, kept: false };
  });
}

export const sourceText = (units: SourceUnit[]) => units.map((u) => u.text).join("\n");

// 글 → 단위. 이어진 "|" 줄들은 표 하나.
export function splitUnits(text: string): string[] {
  const units: string[] = [];
  let prevTable = false;
  for (const line of text.split("\n")) {
    const table = line.startsWith("|");
    if (table && prevTable) units[units.length - 1] += `\n${line}`;
    else units.push(line);
    prevTable = table;
  }
  return units;
}

// --- 글 → 블록 ---

// \x는 글자 x, <br>은 줄바꿈.
function unescape(s: string): string {
  return s.replace(/\\(.)|<br>/g, (_m, ch: string | undefined) => ch ?? "\n");
}

// from부터 이스케이프를 건너뛰며 token이 처음 나오는 위치. 없으면 -1.
function findClose(s: string, from: number, token: string): number {
  for (let i = from; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s.startsWith(token, i)) return i;
  }
  return -1;
}

const MAX_TEXT = 2000; // Notion rich_text 한 조각 한도

export function parseInline(s: string): RichTextRequest[] {
  const out: RichTextRequest[] = [];
  let plain = "";
  const push = (content: string, extra: { link?: string; bold?: true; italic?: true; code?: true } = {}) => {
    const { link, ...annotations } = extra;
    for (let i = 0; i < content.length; i += MAX_TEXT)
      out.push({
        type: "text",
        text: { content: content.slice(i, i + MAX_TEXT), link: link ? { url: link } : null },
        ...(Object.keys(annotations).length ? { annotations } : {}),
      });
  };
  const flush = () => {
    if (plain) push(plain);
    plain = "";
  };
  let i = 0;
  while (i < s.length) {
    if (s[i] === "\\" && i + 1 < s.length) {
      plain += s[i + 1];
      i += 2;
      continue;
    }
    if (s.startsWith("<br>", i)) {
      plain += "\n";
      i += 4;
      continue;
    }
    if (s[i] === "`") {
      const end = s.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        push(s.slice(i + 1, end), { code: true });
        i = end + 1;
        continue;
      }
    }
    const mark = s.startsWith("**", i) ? "**" : s[i] === "*" ? "*" : null;
    if (mark) {
      const end = findClose(s, i + mark.length, mark);
      if (end > i + mark.length) {
        flush();
        push(unescape(s.slice(i + mark.length, end)), mark === "**" ? { bold: true } : { italic: true });
        i = end + mark.length;
        continue;
      }
    }
    if (s[i] === "[") {
      const close = findClose(s, i + 1, "]");
      const urlEnd = close > i && s[close + 1] === "(" ? s.indexOf(")", close + 2) : -1;
      const url = urlEnd > 0 ? s.slice(close + 2, urlEnd) : "";
      if (/^https?:\/\/\S+$/.test(url)) {
        flush();
        push(unescape(s.slice(i + 1, close)), { link: url });
        i = urlEnd + 1;
        continue;
      }
    }
    plain += s[i];
    i++;
  }
  flush();
  return out;
}

// "| a | b\| c |" → ["a", "b\| c"] (이스케이프는 parseInline이 푼다).
function splitCells(line: string): string[] {
  const body = line.replace(/^\|/, "").replace(/(^|[^\\])\|\s*$/, "$1");
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && i + 1 < body.length) {
      cell += body[i]! + body[i + 1];
      i++;
    } else if (body[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += body[i];
  }
  cells.push(cell.trim());
  return cells;
}

function textToTable(text: string): BlockRequest {
  const lines = text.split("\n");
  const header = lines.length > 1 && SEPARATOR.test(lines[1]!);
  const rows = lines.filter((_, i) => !(header && i === 1)).map(splitCells);
  const width = Math.max(...rows.map((r) => r.length));
  return {
    type: "table",
    table: {
      table_width: width,
      has_column_header: header,
      has_row_header: false,
      children: rows.map((r) => ({
        type: "table_row",
        table_row: { cells: Array.from({ length: width }, (_, i) => parseInline(r[i] ?? "")) },
      })),
    },
  };
}

export function textToBlock(text: string, colors: Record<string, string> = {}): BlockRequest {
  if (text.startsWith("|")) return textToTable(text);
  const block = (type: string, content: string, extra: Record<string, unknown> = {}): BlockRequest => ({
    type,
    [type]: { rich_text: parseInline(content), ...(colors[type] ? { color: colors[type] } : {}), ...extra },
  });
  let m = text.match(/^!>(?: (.*))?$/);
  if (m) {
    const icon = colors[CALLOUT_ICON] ? JSON.parse(colors[CALLOUT_ICON]) : null;
    return block("callout", m[1] ?? "", icon ? { icon } : {});
  }
  if (text === "---") return { type: "divider", divider: {} };
  m = text.match(/^(#{1,3})(?: (.*))?$/);
  if (m) return block(`heading_${m[1]!.length}`, m[2] ?? "");
  m = text.match(/^- \[( |x)\](?: (.*))?$/);
  if (m) return block("to_do", m[2] ?? "", { checked: m[1] === "x" });
  m = text.match(/^-(?: (.*))?$/);
  if (m) return block("bulleted_list_item", m[1] ?? "");
  m = text.match(/^\d+\.(?: (.*))?$/);
  if (m) return block("numbered_list_item", m[1] ?? "");
  m = text.match(/^>(?: (.*))?$/);
  if (m) return block("quote", m[1] ?? "");
  return block("paragraph", text);
}

// --- 쓰기 계획 ---

export class BodyEditError extends Error {}

export type BodyWritePlan = { inserts: { after: string | null; blocks: BlockRequest[] }[]; deletes: string[] };

export function planBodyWrite(current: SourceUnit[], nextText: string, colors: Record<string, string> = {}): BodyWritePlan {
  const next = splitUnits(nextText);
  const keptNow = current.filter((u) => u.kept).map((u) => u.text);
  const keptNext = next.filter((u) => PLACEHOLDER.test(u));
  if (keptNow.length !== keptNext.length || keptNow.some((u, i) => u !== keptNext[i]))
    throw new BodyEditError("[[보존 …]] 줄은 지우거나 고치거나 순서를 바꿀 수 없습니다. 그 블록은 Notion에서 고쳐 주세요.");

  // 보존 블록을 경계로 구간을 나눈다. 구간의 기준(anchor)은 앞 보존 블록(첫 구간은 없음).
  const oldSegs: { anchor: string | null; units: SourceUnit[] }[] = [{ anchor: null, units: [] }];
  for (const u of current) {
    if (u.kept) oldSegs.push({ anchor: u.id, units: [] });
    else oldSegs[oldSegs.length - 1]!.units.push(u);
  }
  const newSegs: string[][] = [[]];
  for (const u of next) {
    if (PLACEHOLDER.test(u)) newSegs.push([]);
    else newSegs[newSegs.length - 1]!.push(u);
  }

  const plan: BodyWritePlan = { inserts: [], deletes: [] };
  oldSegs.forEach((seg, index) => {
    const O = seg.units;
    const N = newSegs[index]!;
    let p = 0;
    while (p < O.length && p < N.length && O[p]!.text === N[p]) p++;
    let s = 0;
    while (s < O.length - p && s < N.length - p && O[O.length - 1 - s]!.text === N[N.length - 1 - s]) s++;
    let oMid = O.slice(p, O.length - s);
    let nMid = N.slice(p, N.length - s);
    if (!oMid.length && !nMid.length) return;
    let after = p > 0 ? O[p - 1]!.id : seg.anchor;
    if (after === null && current.length) {
      // 페이지 맨 앞에 넣을 방법이 없어(API는 "이 블록 뒤"만 받는다) 옛 첫 블록 뒤에 넣고 그 블록을 지운다.
      if (!oMid.length && s > 0) {
        oMid = O.slice(p, O.length - s + 1);
        nMid = N.slice(p, N.length - s + 1);
      }
      if (!oMid.length) throw new BodyEditError("페이지 맨 위 [[보존 …]] 줄 앞에는 쓸 수 없습니다. 그 아래에 써 주세요.");
      after = oMid[0]!.id;
    }
    if (nMid.length) plan.inserts.push({ after, blocks: nMid.map((u) => textToBlock(u, colors)) });
    plan.deletes.push(...oMid.map((u) => u.id));
  });
  return plan;
}

// --- 화면 편집기용 블록 모양 ---

// 편집기와 주고받는 단위. 고칠 수 있는 블록은 화면 블록 모양 그대로(글자 서식은 굵게·기울임·코드·링크 하나씩),
// 보존 블록은 자리표 글(kept)과 그릴 블록(blocks — 받을 때만).
export type EditUnit = WhitepaperBlock | { kept: string; blocks?: WhitepaperBlock[] };

// 고칠 수 있는 Notion 블록 → 화면 블록 모양. 색·아이콘은 페이지 공통이라 글엔 안 들어가지만 그리기 위해 아이콘은 싣는다.
export function toEditBlock(block: NotionBlock, rows: NotionBlock[] = []): WhitepaperBlock {
  const body = (block[block.type] ?? {}) as { rich_text?: unknown; checked?: boolean; has_column_header?: boolean; icon?: { type?: string; emoji?: string } | null };
  if (block.type === "divider") return { type: "divider" };
  if (block.type === "table")
    return {
      type: "table",
      hasColumnHeader: Boolean(body.has_column_header),
      rows: rows.map((r) => ((r.table_row as { cells?: unknown[] }).cells ?? []).map(toSpans)),
    };
  const out: WhitepaperBlock = { type: block.type, richText: toSpans(body.rich_text) };
  if (block.type === "to_do") out.checked = Boolean(body.checked);
  if (block.type === "callout") out.icon = body.icon?.type === "emoji" ? (body.icon.emoji ?? null) : null;
  return out;
}

const toItems = (spans: RichTextSpan[] = []): RichTextItem[] =>
  spans.map((s) => ({
    type: "text",
    plain_text: s.text,
    href: s.href ?? null,
    annotations: { bold: !!s.bold, italic: !!s.italic, code: !!s.code, underline: !!s.underline, strikethrough: !!s.strikethrough },
  }));

// 화면 블록 모양 → 글 한 단위(blockToText와 같은 규칙). 글로 못 옮기면 null.
export function editBlockToText(b: WhitepaperBlock): string | null {
  if (b.type === "table") {
    const rows = (b.rows ?? []).map((cells, i) => ({ id: `r${i}`, type: "table_row", table_row: { cells: cells.map(toItems) } }));
    return blockToText({ id: "", type: "table", table: { has_column_header: !!b.hasColumnHeader } }, {}, rows);
  }
  return blockToText({ id: "", type: b.type, [b.type]: { rich_text: toItems(b.richText), checked: b.checked } });
}

// 편집기가 보낸 단위들 → planBodyWrite가 받는 글.
export function unitsToSource(units: EditUnit[]): string {
  const lines = units.map((u, i) => {
    if ("kept" in u) return u.kept;
    const text = editBlockToText(u);
    if (text === null) throw new BodyEditError(`${i + 1}번째 블록을 Notion 블록으로 옮길 수 없습니다(서식은 한 글자에 하나만).`);
    if (u.type === "table" && i > 0 && "type" in units[i - 1]! && (units[i - 1] as WhitepaperBlock).type === "table")
      throw new BodyEditError("표 두 개를 바로 붙일 수 없습니다. 사이에 빈 줄을 하나 두세요.");
    return text;
  });
  return lines.join("\n");
}

// --- Notion 호출 ---

export async function readBody(pageId: string) {
  const blocks = await listChildren(pageId);
  const tableRows: Record<string, NotionBlock[]> = {};
  for (const b of blocks) if (b.type === "table") tableRows[b.id] = await listChildren(b.id);
  return { units: blocksToSource(blocks, tableRows), colors: colorsByType(blocks), blocks, tableRows };
}

// 편집기에 줄 단위들. 보존 블록은 상세 화면과 같은 모양으로 그려 보이도록 자식까지 읽는다.
export async function editUnits(read: Awaited<ReturnType<typeof readBody>>): Promise<EditUnit[]> {
  return Promise.all(
    read.units.map(async (u, i) => {
      const block = read.blocks[i]!;
      if (u.kept) return { kept: u.text, blocks: (await convertBlock(block, 0)) ?? [] };
      return toEditBlock(block, read.tableRows[block.id]);
    }),
  );
}

export async function writeBody(pageId: string, plan: BodyWritePlan): Promise<void> {
  const notion = getNotionClient();
  for (const insert of plan.inserts) {
    let after = insert.after;
    for (let i = 0; i < insert.blocks.length; i += 100) {
      const chunk = insert.blocks.slice(i, i + 100);
      const res = await callNotionRateLimited(() =>
        notion.blocks.children.append({
          block_id: pageId,
          children: chunk as Parameters<typeof notion.blocks.children.append>[0]["children"],
          ...(after ? { after } : {}),
        }),
      );
      // 응답 results는 새로 붙인 블록부터 순서대로 온다 — 다음 조각은 이번 조각의 끝 뒤에 붙인다.
      after = res.results[chunk.length - 1]?.id ?? after;
    }
  }
  for (const id of plan.deletes) await callNotionRateLimited(() => notion.blocks.delete({ block_id: id }));
}
