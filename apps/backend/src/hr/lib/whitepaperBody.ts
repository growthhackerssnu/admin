// 프로젝트 상세에서 백서 본문(Notion 페이지 블록)을 화면 편집기로 고치는 부분. 읽기(화면용)는 whitepapers.ts가 한다.
//
// 모양: 블록 트리를 편집 단위(EditUnit)로 주고받는다. 블록마다 Notion id를 달고, 하위 블록(목록 안 목록·토글 안 내용·
// 열 안 내용·표 행)은 children으로 내려간다. 글자 서식은 굵게·기울임·밑줄·취소선·코드·글자색·링크를 겹쳐 쓸 수 있고,
// 멘션(사람·페이지·DB·날짜)과 수식은 그대로 둔다.
// 여기서 고칠 수 없는 블록(하위 페이지·DB, 동기화 블록, 임베드·북마크·파일, 수식 블록, 링크 미리보기 멘션 등)은
// 보존(kept) 단위로 보내고 손대지 않는다 — 지우거나 옮길 수 없다(이유는 reason).
//
// 쓰기(planBodyWrite): 부모마다 옛 자식과 새 자식을 id로 맞춘다. 순서가 그대로인 블록(가장 긴 공통 부분열)은
// 내용이 바뀐 것만 blocks.update로 고치고(댓글·하위 블록 유지), 새 블록·옮긴 블록·종류가 바뀐 블록은 새로 만들고
// 옛 블록은 지운다. 새로 넣기·고치기를 다 한 뒤에 지우기를 해서, 중간에 실패해도 내용이 사라지지 않고 겹칠 뿐이다.
// Notion에 다시 만들 수 없는 블록(보존 블록, Notion에 올린 이미지, 파일 아이콘 콜아웃, 열)은 "고정"이라 옮길 수 없다
// (다른 블록을 그 앞뒤로 옮기는 것은 된다). Notion API는 "이 블록 뒤에 넣기"만 되므로 부모의 맨 앞에 넣을 때는
// 맨 앞 블록 뒤에 넣고 그 블록을 새로 만든다(그 블록이 고정이면 거절).
// 안 고치고 저장하면 할 일이 없다. 편집을 시작한 뒤 Notion에서 바뀌었으면(revision이 다르면) 덮어쓰지 않는다.
import { createHash } from "node:crypto";
import { callNotionRateLimited, getNotionClient } from "./notion";
import { convertBlock, listChildren, type NotionBlock, type WhitepaperBlock } from "./whitepapers";

export type Span = {
  text: string;
  href?: string | null;
  bold?: true;
  italic?: true;
  strikethrough?: true;
  underline?: true;
  code?: true;
  color?: string;
  mention?: Record<string, unknown>;
  equation?: string;
};
export type Icon = { type: string; [key: string]: unknown } | null;

export type EditBlock = {
  id?: string | null;
  type: string;
  richText?: Span[];
  color?: string;
  checked?: boolean;
  icon?: Icon;
  toggleable?: boolean;
  language?: string;
  caption?: Span[];
  url?: string;
  hosted?: boolean;
  hasColumnHeader?: boolean;
  hasRowHeader?: boolean;
  cells?: Span[][];
  children?: EditUnit[];
};
export type KeptUnit = { kept: string; id: string; reason: string; blocks?: WhitepaperBlock[] };
export type EditUnit = EditBlock | KeptUnit;

export const isKept = (u: EditUnit): u is KeptUnit => "kept" in u;

export class BodyEditError extends Error {}

const TEXT_TYPES = new Set([
  "paragraph", "heading_1", "heading_2", "heading_3", "heading_4", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote", "callout",
]);
const EDITABLE = new Set([...TEXT_TYPES, "code", "divider", "image", "table", "table_row", "column_list", "column"]);
// 하위 블록을 가질 수 있는 종류(제목은 토글 제목일 때만).
const CONTAINERS = new Set([...TEXT_TYPES, "table", "column_list", "column"]);
const MAX_DEPTH = 8;
const WRITABLE_MENTIONS = new Set(["user", "page", "database", "date"]);

const KEPT_LABEL: Record<string, string> = {
  child_page: "하위 페이지", child_database: "데이터베이스", synced_block: "동기화 블록", bookmark: "북마크", embed: "임베드",
  link_preview: "링크 미리보기", file: "파일", pdf: "PDF", video: "동영상", audio: "오디오", equation: "수식",
  table_of_contents: "목차", breadcrumb: "탐색 경로", link_to_page: "페이지 링크", template: "템플릿", unsupported: "Notion 전용 블록",
};

// --- 글자 ---

type RichItem = {
  type?: string;
  plain_text?: string;
  href?: string | null;
  text?: { content?: string; link?: { url?: string } | null };
  mention?: { type?: string; [key: string]: unknown };
  equation?: { expression?: string };
  annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; underline?: boolean; code?: boolean; color?: string };
};

// 멘션은 쓸 때 필요한 값만 남긴다(사람 이름·아바타 같은 읽기 전용 값은 버림).
function writableMention(m: RichItem["mention"]): Record<string, unknown> | null {
  const type = m?.type;
  if (!type || !WRITABLE_MENTIONS.has(type)) return null;
  const value = (m[type] ?? {}) as Record<string, unknown>;
  if (type === "date") return { type, date: { start: value.start, end: value.end ?? null, time_zone: value.time_zone ?? null } };
  return { type, [type]: { id: value.id } };
}

const MARKS = ["bold", "italic", "strikethrough", "underline", "code"] as const;
const styleKey = (s: Span) => JSON.stringify([s.href ?? null, ...MARKS.map((k) => !!s[k]), s.color ?? "default"]);

// 서식이 같은 이웃 글 조각은 하나로(멘션·수식은 따로). 빈 글 조각은 뺀다.
export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const raw of spans) {
    // 같은 뜻을 같은 모양으로(null 링크·false 서식·기본색은 뺀다).
    const s: Span = { text: raw.text ?? "" };
    if (raw.href) s.href = raw.href;
    for (const k of MARKS) if (raw[k]) s[k] = true;
    if (raw.color && raw.color !== "default") s.color = raw.color;
    if (raw.mention) s.mention = raw.mention;
    if (raw.equation !== undefined) s.equation = raw.equation;
    if (!s.mention && s.equation === undefined && !s.text) continue;
    const last = out[out.length - 1];
    if (last && !last.mention && last.equation === undefined && !s.mention && s.equation === undefined && styleKey(last) === styleKey(s))
      out[out.length - 1] = { ...last, text: last.text + s.text };
    else out.push(s);
  }
  return out;
}

// 다시 쓸 수 없는 조각(링크 미리보기 멘션 등)이 있으면 null.
export function toSpans(items: unknown): Span[] | null {
  const out: Span[] = [];
  for (const t of (items ?? []) as RichItem[]) {
    const span: Span = { text: t.plain_text ?? "" };
    const a = t.annotations ?? {};
    for (const k of MARKS) if (a[k]) span[k] = true;
    if (a.color && a.color !== "default") span.color = a.color;
    if (t.type === "text") {
      const link = t.text?.link?.url ?? null;
      if (link) span.href = link;
    } else if (t.type === "mention") {
      const mention = writableMention(t.mention);
      if (!mention) return null;
      span.mention = mention;
    } else if (t.type === "equation") span.equation = t.equation?.expression ?? "";
    else return null;
    out.push(span);
  }
  return mergeSpans(out);
}

const MAX_TEXT = 2000; // Notion rich_text 한 조각 한도

function toRich(spans: Span[] = []): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const s of mergeSpans(spans)) {
    const annotations = { ...Object.fromEntries(MARKS.map((k) => [k, !!s[k]])), color: s.color ?? "default" };
    if (s.mention) out.push({ type: "mention", mention: s.mention, annotations });
    else if (s.equation !== undefined) out.push({ type: "equation", equation: { expression: s.equation }, annotations });
    else
      for (let i = 0; i < s.text.length; i += MAX_TEXT)
        out.push({ type: "text", text: { content: s.text.slice(i, i + MAX_TEXT), link: s.href ? { url: s.href } : null }, annotations });
  }
  return out;
}

// --- 읽기 ---

type TreeNode = { block: NotionBlock; children: TreeNode[] | null };

// 하위 블록은 한 단계씩 내려가며 몇 개씩 같이 읽는다. 한꺼번에 다 부르면 Notion 호출 순서(notion.ts)를 독차지해 다른 화면이 기다린다.
const READ_AT_ONCE = 3;
async function readTree(pageId: string): Promise<TreeNode[]> {
  const root: TreeNode[] = [];
  let level: { id: string; into: TreeNode[] }[] = [{ id: pageId, into: root }];
  for (let depth = 0; level.length; depth++) {
    const next: typeof level = [];
    const queue = [...level];
    const worker = async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        for (const block of await listChildren(item.id)) {
          const descend = block.has_children && CONTAINERS.has(block.type) && depth < MAX_DEPTH;
          const node: TreeNode = { block, children: block.has_children && !descend ? null : [] };
          item.into.push(node);
          if (descend) next.push({ id: block.id, into: node.children! });
        }
      }
    };
    await Promise.all(Array.from({ length: READ_AT_ONCE }, worker));
    level = next;
  }
  return root;
}

const body = (b: NotionBlock) => (b[b.type] ?? {}) as Record<string, unknown>;

// 블록 하나를 편집 단위로(자식 제외). 고칠 수 없으면 그 이유.
function toEdit(b: NotionBlock): EditBlock | string {
  const v = body(b);
  if (!EDITABLE.has(b.type)) return `${KEPT_LABEL[b.type] ?? "Notion 전용 블록"} · Notion에서만 고칠 수 있어요`;
  const color = typeof v.color === "string" && v.color !== "default" ? v.color : undefined;
  const base: EditBlock = { id: b.id, type: b.type, ...(color ? { color } : {}) };
  if (TEXT_TYPES.has(b.type)) {
    const richText = toSpans(v.rich_text);
    if (!richText) return "링크 미리보기 같은 Notion 전용 멘션이 있어 Notion에서만 고칠 수 있어요";
    base.richText = richText;
    if (b.type === "to_do") base.checked = !!v.checked;
    if (b.type === "callout") base.icon = (v.icon as Icon) ?? null;
    if (b.type.startsWith("heading_") && v.is_toggleable) base.toggleable = true;
    return base;
  }
  if (b.type === "code") {
    const richText = toSpans(v.rich_text);
    if (!richText || richText.some((s) => s.mention || s.equation !== undefined || s.href || MARKS.some((k) => s[k]) || s.color))
      return "서식이 있는 코드 블록은 Notion에서만 고칠 수 있어요";
    return { ...base, richText, language: (v.language as string) ?? "plain text", caption: toSpans(v.caption) ?? [] };
  }
  if (b.type === "image") {
    const url = (v.file as { url?: string })?.url ?? (v.external as { url?: string })?.url;
    const caption = toSpans(v.caption);
    if (!url || !caption) return "이 이미지는 Notion에서만 고칠 수 있어요";
    return { ...base, url, hosted: v.type === "file" || undefined, caption };
  }
  if (b.type === "table") return { ...base, hasColumnHeader: !!v.has_column_header, hasRowHeader: !!v.has_row_header };
  if (b.type === "table_row") {
    const cells = ((v.cells ?? []) as unknown[]).map(toSpans);
    if (cells.some((c) => !c)) return "Notion 전용 멘션이 있는 표 행이에요";
    return { ...base, cells: cells as Span[][] };
  }
  return base; // divider, column_list, column
}

function keptLabel(b: NotionBlock): string {
  const v = body(b) as { rich_text?: { plain_text?: string }[]; title?: string };
  const text = ((v.rich_text ?? []).map((t) => t.plain_text ?? "").join("") || v.title || "").replace(/\s+/g, " ").trim();
  const label = KEPT_LABEL[b.type] ?? "Notion 전용 블록";
  return text ? `${label} · ${text.length > 30 ? `${text.slice(0, 30)}…` : text}` : label;
}

function toUnit(node: TreeNode): EditUnit {
  const edit = toEdit(node.block);
  if (typeof edit === "string") return { kept: keptLabel(node.block), id: node.block.id, reason: edit };
  if (node.children === null) return { kept: keptLabel(node.block), id: node.block.id, reason: "하위 블록이 너무 깊어 Notion에서만 고칠 수 있어요" };
  if (node.children.length) edit.children = node.children.map(toUnit);
  return edit;
}

// 종류마다 페이지 안의 블록 색이 하나뿐이면 그 색(새로 만드는 같은 종류 블록도 그 색). 콜아웃 아이콘도 같은 식.
const CALLOUT_ICON = "callout:icon";
function colorsByType(nodes: TreeNode[]): Record<string, string> {
  const seen = new Map<string, Set<string>>();
  const add = (key: string, value: string) => seen.set(key, (seen.get(key) ?? new Set()).add(value));
  const walk = (list: TreeNode[]) =>
    list.forEach((n) => {
      const v = body(n.block);
      if (typeof v.color === "string") add(n.block.type, v.color);
      if (n.block.type === "callout") add(CALLOUT_ICON, JSON.stringify(v.icon ?? null));
      if (n.children) walk(n.children);
    });
  walk(nodes);
  const icon = seen.get(CALLOUT_ICON);
  if (icon && [...icon].some((i) => !creatableIcon(JSON.parse(i) as Icon))) seen.delete(CALLOUT_ICON);
  return Object.fromEntries([...seen].filter(([, c]) => c.size === 1).map(([type, c]) => [type, [...c][0]!]));
}

const creatableIcon = (icon: Icon | undefined) => !icon || icon.type === "emoji" || icon.type === "external";

export type BodyRead = { units: EditUnit[]; colors: Record<string, string>; nodes: TreeNode[] };

export async function readBody(pageId: string): Promise<BodyRead> {
  const nodes = await readTree(pageId);
  return { units: nodes.map(toUnit), colors: colorsByType(nodes), nodes };
}

// 편집 시작 시점 표시. 고칠 수 있는 내용·보존 블록 자리가 같으면 같다(그리기용 값은 빼고).
export function revisionOf(units: EditUnit[]): string {
  const strip = (u: EditUnit): unknown =>
    isKept(u) ? { kept: u.id } : { ...u, url: u.hosted ? undefined : u.url, children: u.children?.map(strip) };
  return createHash("sha256").update(JSON.stringify(units.map(strip))).digest("hex");
}

// 편집기에 줄 단위들. 보존 블록은 상세 화면과 같은 모양으로 그려 보이도록 렌더 블록을 붙인다.
export async function withRendering(read: BodyRead): Promise<EditUnit[]> {
  const byId = new Map<string, NotionBlock>();
  const walk = (list: TreeNode[]) => list.forEach((n) => (byId.set(n.block.id, n.block), n.children && walk(n.children)));
  walk(read.nodes);
  const render = async (u: EditUnit): Promise<EditUnit> => {
    if (isKept(u)) return { ...u, blocks: (await convertBlock(byId.get(u.id)!, 0)) ?? [] };
    return u.children ? { ...u, children: await Promise.all(u.children.map(render)) } : u;
  };
  return Promise.all(read.units.map(render));
}

// --- 쓰기 계획 ---

export type CreateReq = { type: string; [key: string]: unknown; children?: CreateReq[] };
export type WriteOp =
  | { kind: "append"; parent: string; after: string | null; blocks: CreateReq[] }
  | { kind: "update"; id: string; type: string; body: Record<string, unknown> }
  | { kind: "delete"; id: string };

const width = (u: EditBlock) => (u.children?.[0] as EditBlock | undefined)?.cells?.length ?? 0;

// 고정: Notion에 다시 만들 수 없는 블록(옮길 수 없다).
function pinned(u: EditUnit): boolean {
  if (isKept(u)) return true;
  if (u.type === "image" && u.hosted) return true;
  if (u.type === "callout" && !creatableIcon(u.icon)) return true;
  if (u.type === "column_list" || u.type === "column") return true;
  return (u.children ?? []).some(pinned);
}
// 지울 수 없음: 보존 블록이 안에 있으면.
const hasKept = (u: EditUnit): boolean => isKept(u) || (u.children ?? []).some(hasKept);

// 키 순서와 상관없는 JSON(편집기가 보낸 것과 Notion에서 읽은 것을 비교하려고).
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v)
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
          .join(",")}}`
      : JSON.stringify(v ?? null);

// 서로 비교할 내용(자식·id 제외). Notion 이미지 주소는 읽을 때마다 바뀌어 뺀다.
function contentKey(u: EditBlock): string {
  const { id: _id, children: _c, url, hosted, ...rest } = u;
  const norm = (s?: Span[]) => (s ? mergeSpans(s) : s);
  return stable({
    ...rest,
    url: hosted ? undefined : url,
    richText: norm(rest.richText),
    caption: norm(rest.caption),
    cells: rest.cells?.map((c) => mergeSpans(c)),
    toggleable: rest.toggleable || undefined,
    color: rest.color && rest.color !== "default" ? rest.color : undefined,
    icon: rest.type === "callout" ? (rest.icon ?? null) : undefined,
    checked: rest.type === "to_do" ? !!rest.checked : undefined,
  });
}

function sameKind(o: EditBlock, n: EditBlock): boolean {
  if (o.type !== n.type) return false;
  if (o.type === "table") return width(o) === width(n);
  if (o.type === "table_row") return o.cells?.length === n.cells?.length;
  if (o.type === "image") return !!o.hosted === !!n.hosted;
  return true;
}

function blockBody(u: EditBlock, colors: Record<string, string>, create: boolean, old?: EditBlock): Record<string, unknown> {
  if (TEXT_TYPES.has(u.type)) {
    const out: Record<string, unknown> = { rich_text: toRich(u.richText), color: u.color ?? (create ? colors[u.type] : undefined) ?? "default" };
    if (u.type === "to_do") out.checked = !!u.checked;
    if (u.type.startsWith("heading_")) out.is_toggleable = !!u.toggleable;
    if (u.type === "callout") {
      const icon = u.icon === undefined ? undefined : u.icon;
      if (create) {
        const fallback = colors[CALLOUT_ICON] ? (JSON.parse(colors[CALLOUT_ICON]) as Icon) : null;
        const use = creatableIcon(icon) && icon ? icon : fallback;
        if (use) out.icon = use;
      } else if (JSON.stringify(icon ?? null) !== JSON.stringify(old?.icon ?? null) && creatableIcon(icon) && icon) out.icon = icon;
    }
    return out;
  }
  if (u.type === "code") return { rich_text: toRich(u.richText), language: u.language ?? "plain text", caption: toRich(u.caption) };
  if (u.type === "image") {
    if (create) return { type: "external", external: { url: u.url }, caption: toRich(u.caption) };
    return { caption: toRich(u.caption), ...(!u.hosted && u.url !== old?.url ? { external: { url: u.url } } : {}) };
  }
  if (u.type === "table") return { has_column_header: !!u.hasColumnHeader, has_row_header: !!u.hasRowHeader };
  if (u.type === "table_row") return { cells: (u.cells ?? []).map((c) => toRich(c)) };
  return {};
}

const SAFE_URL = /^https?:\/\/\S+$/;

function createReq(u: EditUnit, colors: Record<string, string>, pinnedIds: Set<string>): CreateReq {
  if (isKept(u) || (u.id && pinnedIds.has(u.id)))
    throw new BodyEditError("잠긴 블록(Notion에 올린 이미지·Notion 전용 블록·열)은 다른 자리로 옮기거나 다른 블록 안으로 넣을 수 없어요.");
  if (u.type === "column_list" || u.type === "column") throw new BodyEditError("열 나누기는 새로 만들 수 없어요. Notion에서 만들어 주세요.");
  if (u.type === "image" && !SAFE_URL.test(u.url ?? "")) throw new BodyEditError("이미지 주소는 http(s)로 시작해야 해요.");
  const children = (u.children ?? []).map((c) => createReq(c, colors, pinnedIds));
  if (u.type === "table") {
    if (!children.length) throw new BodyEditError("빈 표는 만들 수 없어요.");
    return { type: "table", table: { table_width: width(u), ...blockBody(u, colors, true), children } };
  }
  return { type: u.type, [u.type]: blockBody(u, colors, true), ...(children.length ? { children } : {}) };
}

// 가중치 있는 가장 긴 증가 부분열(고정 블록은 꼭 들어가게 아주 무겁게). 반환: 고른 새 목록 위치들.
function keepSet(pairs: number[], weights: number[]): Set<number> {
  const n = pairs.length;
  const best = new Array<number>(n).fill(0);
  const prev = new Array<number>(n).fill(-1);
  let top = -1;
  for (let j = 0; j < n; j++) {
    if (pairs[j]! < 0) continue;
    best[j] = weights[j]!;
    for (let k = 0; k < j; k++)
      if (pairs[k]! >= 0 && pairs[k]! < pairs[j]! && best[k]! + weights[j]! > best[j]!) {
        best[j] = best[k]! + weights[j]!;
        prev[j] = k;
      }
    if (top < 0 || best[j]! > best[top]!) top = j;
  }
  const keep = new Set<number>();
  for (let j = top; j >= 0; j = prev[j]!) keep.add(j);
  return keep;
}

const size = (u: EditUnit): number => 1 + (isKept(u) ? 0 : (u.children ?? []).reduce((a, c) => a + size(c), 0));

export function planBodyWrite(pageId: string, current: EditUnit[], next: EditUnit[], colors: Record<string, string> = {}): WriteOp[] {
  const pinnedIds = new Set<string>();
  const walk = (list: EditUnit[]) => list.forEach((u) => (pinned(u) && u.id && pinnedIds.add(u.id), !isKept(u) && u.children && walk(u.children)));
  walk(current);
  const writes: WriteOp[] = [];
  const deletes: string[] = [];

  const diff = (parent: string, olds: EditUnit[], news: EditUnit[]) => {
    const oldPos = new Map(olds.map((o, i) => [o.id ?? "", i]));
    const pairs = news.map((n) => {
      const i = n.id ? oldPos.get(n.id) : undefined;
      if (i === undefined) return -1;
      const o = olds[i]!;
      if (isKept(o) || isKept(n)) return isKept(o) && isKept(n) ? i : -1;
      return sameKind(o, n) ? i : -1;
    });
    const keep = keepSet(pairs, pairs.map((i) => (i >= 0 && pinned(olds[i]!) ? 1e6 : i >= 0 ? size(olds[i]!) : 0)));
    // 맨 앞(첫 유지 블록 앞)에 넣을 게 있으면 옛 첫 블록 뒤에 넣는다. 옛 첫 블록이 유지 블록이면 그것도 새로 만든다.
    const firstKept = keep.size ? Math.min(...keep) : -1;
    let anchor: string | null = null;
    if (firstKept > 0) {
      const first = olds[0]!;
      if (pairs[firstKept] === 0) {
        if (pinned(first)) throw new BodyEditError("맨 앞 잠긴 블록 앞에는 쓸 수 없어요. 그 아래에 써 주세요.");
        keep.delete(firstKept);
      }
      anchor = first.id!;
    }
    const keptOld = new Set([...keep].map((j) => pairs[j]!));
    olds.forEach((o, i) => {
      if (keptOld.has(i)) return;
      if (hasKept(o)) throw new BodyEditError("잠긴 블록은 지우거나 옮길 수 없어요. Notion에서 고쳐 주세요.");
      if (pinned(o) && news.some((n) => n.id === o.id))
        throw new BodyEditError("잠긴 블록(Notion에 올린 이미지·열 등)의 순서는 바꿀 수 없어요. 다른 블록을 옮겨 주세요.");
      deletes.push(o.id!);
    });
    let after = anchor;
    let run: CreateReq[] = [];
    const flush = () => {
      if (run.length) writes.push({ kind: "append", parent, after, blocks: run });
      run = [];
    };
    news.forEach((n, j) => {
      if (!keep.has(j)) {
        run.push(createReq(n, colors, pinnedIds));
        return;
      }
      flush();
      const o = olds[pairs[j]!]!;
      after = o.id!;
      if (isKept(o) || isKept(n)) return;
      const nb = n as EditBlock;
      if (contentKey(o) !== contentKey(nb)) writes.push({ kind: "update", id: o.id!, type: o.type, body: blockBody(nb, colors, false, o) });
      if (o.children?.length || nb.children?.length) diff(o.id!, o.children ?? [], nb.children ?? []);
    });
    flush();
  };
  diff(pageId, current, next);
  return [...writes, ...deletes.map((id) => ({ kind: "delete" as const, id }))];
}

// --- Notion 호출 ---

type AppendChildren = Parameters<ReturnType<typeof getNotionClient>["blocks"]["children"]["append"]>[0]["children"];

async function appendTree(parent: string, after: string | null, blocks: CreateReq[]): Promise<void> {
  const notion = getNotionClient();
  let anchor = after;
  for (let i = 0; i < blocks.length; i += 100) {
    const chunk = blocks.slice(i, i + 100);
    // 표는 행을 같이 만들어야 해서 children을 그대로 두고, 나머지는 만든 뒤 자식을 따로 붙인다(깊이 제한 없음).
    const res = await callNotionRateLimited(() =>
      notion.blocks.children.append({
        block_id: parent,
        children: chunk.map(({ children: _c, ...b }) => b) as AppendChildren,
        ...(anchor ? { after: anchor } : {}),
      }),
    );
    // 응답 results는 새로 붙인 블록부터 순서대로 온다.
    for (const [k, b] of chunk.entries()) {
      const id = res.results[k]?.id;
      if (id && b.children?.length && b.type !== "table") await appendTree(id, null, b.children);
    }
    anchor = res.results[chunk.length - 1]?.id ?? anchor;
  }
}

export async function writeBody(ops: WriteOp[]): Promise<void> {
  const notion = getNotionClient();
  for (const op of ops) {
    if (op.kind === "append") await appendTree(op.parent, op.after, op.blocks);
    else if (op.kind === "update")
      await callNotionRateLimited(() =>
        // SDK 2.3의 blocks.update는 모르는 종류(heading_4)를 오류 없이 빼고 보내서 저장되지 않는다. 그대로 보내는 request를 쓴다.
        notion.request({ path: `blocks/${op.id}`, method: "patch", body: { [op.type]: op.body } }),
      );
  }
  for (const op of ops) if (op.kind === "delete") await callNotionRateLimited(() => notion.blocks.delete({ block_id: op.id }));
}
