import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "./errors";
import { getStorageAdminClient } from "./profileImage";
import { QUEST_FILE_BUCKET, codeMarkdown, ensureBucket, getQuestContent, type NotebookCell, type QuestContent } from "./questContent";
import { QUEST_ROOTS, driveToken, findQuestFile, listQuests, requireQuestAccess, type QuestGroup, type QuestKind, type QuestTrack, type QuestType } from "./quests";

// 앱에서 작성하는 새 기수 퀘스트(hr.quest_drafts). 드라이브는 서비스 계정이 보기 권한뿐이라
// 새 기수 퀘스트는 여기서 쓰고, 완성본은 내려받아(.docx·.md) HR이 드라이브에 올린다.
// 서비스 계정에 HR 폴더 편집자 권한을 주면 "드라이브에 올리기"가 바로 올린다(uploadToDrive).
//
// 이전 기수 파일을 가져와 시작하면, 읽기 화면용으로 바꿔 둔 내용(questContent.ts)을 마크다운으로
// 옮겨 본문으로 쓴다. 문서에 박힌 그림(data URI)은 비공개 버킷에 첨부로 옮기고 본문에는
// ![](att:<첨부 id>)만 남긴다 — 본문이 수 MB가 되지 않게. 화면은 열 때 받은 서명 URL로 바꿔 그린다.

export const QUEST_STAGES = ["서류", "면접"] as const satisfies readonly QuestKind[];
export const QUEST_TRACKS = ["DA", "DS", "공통"] as const satisfies readonly QuestTrack[];
export const QUEST_TYPES = [
  "서류 문제",
  "면접 문제",
  "모범답안·풀이",
  "면접 대본",
  "채점 기준",
  "지원서 양식",
  "데이터·코드",
  "기타",
] as const satisfies readonly QuestType[];
export const DRAFT_STATUSES = ["draft", "done"] as const;

export type QuestAttachment = { id: string; path: string; name: string; contentType: string; size: number };

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;

// --- 권한 ---

// 보기는 퀘스트 보관함과 같다(admin·acting). 작성·수정은 admin과 HR팀·교육팀(팀장·팀원).
// 직책은 acting에게만 있어서 alumni는 여기서도 걸린다. "다른 권한으로 보기"는 인증 단계에서
// member가 이미 바뀌어 오므로(applyViewAs) 따로 볼 것이 없다.
export function canEditQuests(member: MemberWithOpsRoles): boolean {
  return member.role === "admin" || hasOpsRole(member, "hr_lead", "hr_member", "edu_lead", "edu_member");
}

export function requireQuestEditor(member: MemberWithOpsRoles): void {
  requireQuestAccess(member);
  if (!canEditQuests(member)) throw new ApiError("FORBIDDEN", "퀘스트 작성은 관리자와 HR팀·교육팀만 할 수 있습니다.");
}

// --- 입력 ---

export const DraftCreateInput = z.object({
  cohort: z.number().int().min(1).max(999),
  stage: z.enum(QUEST_STAGES),
  track: z.enum(QUEST_TRACKS),
  type: z.enum(QUEST_TYPES),
  title: z.string().trim().min(1, "제목을 입력하세요.").max(200),
  basedOnFileId: z.string().min(1).max(200).optional(),
  // 앱에서 쓴 이전 기수 퀘스트에서 시작할 때. basedOnFileId에는 "draft:<id>"로 남긴다.
  basedOnDraftId: z.string().min(1).max(200).optional(),
});

export const DraftPatchInput = z.object({
  // 자동 저장끼리 덮어쓰지 않게, 마지막으로 받은 updatedAt을 같이 보낸다.
  baseUpdatedAt: z.string().datetime(),
  title: z.string().trim().min(1, "제목을 입력하세요.").max(200).optional(),
  body: z.string().max(2_000_000).optional(),
  status: z.enum(DRAFT_STATUSES).optional(),
  stage: z.enum(QUEST_STAGES).optional(),
  track: z.enum(QUEST_TRACKS).optional(),
  type: z.enum(QUEST_TYPES).optional(),
});

export function parseInput<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>).map(([k, m]) => [k, m?.[0] ?? "입력값을 확인하세요."]),
  );
  throw new ApiError("VALIDATION_ERROR", "입력값을 확인하세요.", { fieldErrors });
}

// --- 가져오기: 읽기용 내용 → 마크다운 (순수 함수) ---

type HtmlNode = string | { tag: string; attrs: Record<string, string>; children: HtmlNode[] };

const VOID_TAGS = new Set(["br", "img", "hr", "meta", "link", "input", "col"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

// mammoth가 만드는 HTML은 잘 닫힌 단순한 태그뿐이라(p·h·strong·em·a·img·ul/ol·table) 작은 파서로 충분하다.
function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode[] = [];
  const stack: { tag: string; children: HtmlNode[] }[] = [{ tag: "", children: root }];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1]!;
    if (m[0].startsWith("<!--")) continue;
    if (!m[2]) {
      top.children.push(decodeEntities(m[0]));
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      const at = stack.map((s) => s.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? "").matchAll(/([a-zA-Z_:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs[a[1]!.toLowerCase()] = decodeEntities(a[3] ?? a[4] ?? a[5] ?? "");
    }
    const node = { tag, attrs, children: [] as HtmlNode[] };
    top.children.push(node);
    if (!VOID_TAGS.has(tag) && !(m[3] ?? "").trim().endsWith("/")) stack.push(node);
  }
  return root;
}

const BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "pre", "blockquote", "div", "hr", "thead", "tbody", "section"]);
const isBlock = (n: HtmlNode) => typeof n !== "string" && BLOCK_TAGS.has(n.tag);

const escapeText = (t: string) => t.replace(/([\\`*_[\]])/g, "\\$1");

// 앞뒤 공백을 표시 밖으로 뺀다("** 굵게 **"는 마크다운에서 굵게가 안 된다).
function wrap(mark: string, inner: string): string {
  if (!inner.trim()) return inner;
  const lead = /^\s*/.exec(inner)![0];
  const trail = /\s*$/.exec(inner)![0];
  return `${lead}${mark}${inner.trim()}${mark}${trail}`;
}

function inline(nodes: HtmlNode[], inCell = false): string {
  return nodes
    .map((n): string => {
      if (typeof n === "string") return escapeText(n.replace(/\s+/g, " "));
      const inner = () => inline(n.children, inCell);
      switch (n.tag) {
        case "strong":
        case "b":
          return wrap("**", inner());
        case "em":
        case "i":
          return wrap("*", inner());
        case "s":
        case "del":
          return wrap("~~", inner());
        case "code":
          return `\`${n.children.map((c) => (typeof c === "string" ? c : "")).join("")}\``;
        case "br":
          return inCell ? " " : "  \n";
        case "img":
          return n.attrs.src ? `![${escapeText(n.attrs.alt ?? "")}](${n.attrs.src})` : "";
        case "a":
          return n.attrs.href ? `[${inner().trim()}](${n.attrs.href})` : inner();
        default:
          return inner();
      }
    })
    .join("");
}

function list(node: Exclude<HtmlNode, string>, depth: number): string {
  const ordered = node.tag === "ol";
  return node.children
    .filter((c): c is Exclude<HtmlNode, string> => typeof c !== "string" && c.tag === "li")
    .map((li, i) => {
      const marker = ordered ? `${i + 1}. ` : "- ";
      const pad = "   ".repeat(depth);
      const text = inline(li.children.filter((c) => !isBlock(c))).trim();
      const nested = li.children
        .filter((c): c is Exclude<HtmlNode, string> => typeof c !== "string" && (c.tag === "ul" || c.tag === "ol"))
        .map((c) => `\n${list(c, depth + 1)}`)
        .join("");
      const paras = li.children
        .filter((c): c is Exclude<HtmlNode, string> => typeof c !== "string" && c.tag === "p")
        .map((p) => inline(p.children).trim())
        .join(" ");
      return `${pad}${marker}${[text, paras].filter(Boolean).join(" ")}${nested}`;
    })
    .join("\n");
}

function table(node: Exclude<HtmlNode, string>): string {
  const rows: string[][] = [];
  const collect = (n: HtmlNode) => {
    if (typeof n === "string") return;
    if (n.tag === "tr") {
      rows.push(
        n.children
          .filter((c): c is Exclude<HtmlNode, string> => typeof c !== "string" && (c.tag === "td" || c.tag === "th"))
          .map((c) => {
            const parts = c.children.map((x) => (typeof x !== "string" && BLOCK_TAGS.has(x.tag) ? inline(x.children, true) : inline([x], true)));
            return parts.join(" ").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
          }),
      );
    } else n.children.forEach(collect);
  };
  collect(node);
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return [line(rows[0]!), `| ${Array(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

function blocks(nodes: HtmlNode[]): string[] {
  const out: string[] = [];
  let run: HtmlNode[] = [];
  const flush = () => {
    const text = inline(run).trim();
    if (text) out.push(text);
    run = [];
  };
  for (const n of nodes) {
    if (!isBlock(n)) {
      run.push(n);
      continue;
    }
    flush();
    const el = n as Exclude<HtmlNode, string>;
    const h = /^h([1-6])$/.exec(el.tag);
    if (h) {
      const text = inline(el.children).trim();
      if (text) out.push(`${"#".repeat(Number(h[1]))} ${text}`);
    } else if (el.tag === "p") {
      const text = inline(el.children).trim();
      if (text) out.push(text);
    } else if (el.tag === "ul" || el.tag === "ol") out.push(list(el, 0));
    else if (el.tag === "table") out.push(table(el));
    else if (el.tag === "hr") out.push("---");
    else if (el.tag === "pre") out.push(codeMarkdown(el.children.map(textOf).join(""), "txt"));
    else if (el.tag === "blockquote") out.push(blocks(el.children).map((b) => b.replace(/^/gm, "> ")).join("\n>\n"));
    else out.push(...blocks(el.children));
  }
  flush();
  return out.filter(Boolean);
}

const textOf = (n: HtmlNode): string => (typeof n === "string" ? n : n.children.map(textOf).join(""));

// docx(mammoth HTML) → 마크다운. 표는 GFM 표로, 셀 안의 문단은 한 줄로 붙인다.
export function htmlToMarkdown(html: string): string {
  return blocks(parseHtml(html)).join("\n\n");
}

// ipynb 셀 → 마크다운. 코드는 python 코드 블록, 출력은 그 아래 text 블록.
export function notebookToMarkdown(cells: NotebookCell[]): string {
  return cells
    .map((c) => {
      if (c.kind === "markdown") return c.source.trim();
      const code = codeMarkdown(c.source, "py");
      return c.output ? `${code}\n\n${codeMarkdown(c.output, "txt")}` : code;
    })
    .join("\n\n");
}

export const driveViewUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`;

// 이전 기수 파일의 읽기용 내용 → 새 퀘스트의 시작 본문.
// PDF·이미지·hwp 등은 글자를 뽑지 않고 원본 링크만 두고 빈 본문으로 시작한다.
export function contentToMarkdown(content: QuestContent, file: { id: string; name: string }): string {
  const source = `> 가져온 원본: [${escapeText(file.name)}](${driveViewUrl(file.id)})`;
  switch (content.format) {
    case "markdown":
      return content.markdown.trim();
    case "html":
      return htmlToMarkdown(content.html);
    case "notebook":
      return notebookToMarkdown(content.cells);
    default:
      return `${source}\n\n이 형식(${content.format === "pdf" ? "PDF" : content.format === "image" ? "그림" : "hwp·zip 등"})은 글자를 옮겨 오지 못했습니다. 원본을 열어 보며 아래에 새로 써 주세요.\n\n`;
  }
}

const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/bmp": "bmp" };

// 본문에 박힌 data:image URI를 떼어 내고 att:<id>로 바꾼다. 떼어 낸 그림은 호출한 쪽이 버킷에 올린다.
export function extractDataImages(markdown: string, newId: () => string = () => crypto.randomUUID()) {
  const images: { id: string; contentType: string; data: Buffer }[] = [];
  const out = markdown.replace(/data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/gi, (_m, type: string, b64: string) => {
    const id = newId();
    images.push({ id, contentType: type.toLowerCase(), data: Buffer.from(b64, "base64") });
    return `att:${id}`;
  });
  return { markdown: out, images };
}

// --- DB ---

const summarySelect = {
  id: true,
  cohort: true,
  stage: true,
  track: true,
  type: true,
  title: true,
  status: true,
  basedOnFileId: true,
  driveFileId: true,
  updatedAt: true,
  updatedBy: { select: { displayName: true } },
} as const;

type SummaryRow = { updatedBy: { displayName: string }; updatedAt: Date } & Record<string, unknown>;

function toSummary<T extends SummaryRow>(row: T) {
  const { updatedBy, updatedAt, ...rest } = row;
  return { ...rest, updatedAt: updatedAt.toISOString(), updatedByName: updatedBy.displayName };
}

export async function listDrafts() {
  const rows = await prisma.questDraft.findMany({ select: summarySelect, orderBy: [{ cohort: "desc" }, { createdAt: "asc" }] });
  return rows.map(toSummary);
}

function attachmentsOf(json: unknown): QuestAttachment[] {
  return Array.isArray(json) ? (json as QuestAttachment[]) : [];
}

async function signAttachments(list: QuestAttachment[], seconds = SIGNED_URL_SECONDS) {
  const storage = getStorageAdminClient();
  if (!storage || list.length === 0) return list.map((a) => ({ ...a, url: null as string | null }));
  const { data } = await storage.storage.from(QUEST_FILE_BUCKET).createSignedUrls(
    list.map((a) => a.path),
    seconds,
  );
  const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return list.map((a) => ({ ...a, url: byPath.get(a.path) ?? null }));
}

export async function getDraft(id: string) {
  const row = await prisma.questDraft.findUnique({ where: { id }, select: { ...summarySelect, body: true, attachments: true } });
  if (!row) throw new ApiError("NOT_FOUND", "퀘스트를 찾을 수 없습니다.");
  const { attachments, ...rest } = row;
  return { ...toSummary(rest), attachments: await signAttachments(attachmentsOf(attachments)) };
}

async function uploadAttachment(draftId: string, name: string, contentType: string, data: Buffer, id: string = crypto.randomUUID()): Promise<QuestAttachment | null> {
  const storage = getStorageAdminClient();
  if (!storage) return null;
  await ensureBucket(storage);
  const ext = IMAGE_EXT[contentType] ?? /\.([A-Za-z0-9]{1,6})$/.exec(name)?.[1]?.toLowerCase() ?? "bin";
  const path = `drafts/${draftId}/${id}.${ext}`; // 경로는 ASCII로(Storage 키 제한)
  const { error } = await storage.storage.from(QUEST_FILE_BUCKET).upload(path, data, { contentType, upsert: false });
  if (error) throw error;
  return { id, path, name, contentType, size: data.length };
}

// 앱에서 쓴 이전 기수 퀘스트를 가져오면 본문은 그대로, 첨부는 새 퀘스트 폴더로 복사한다
// (원래 퀘스트를 지워도 그림이 남게). 첨부 id는 그대로라 본문의 att:<id>도 그대로 맞는다.
async function copyDraftSource(sourceId: string, draftId: string): Promise<{ body: string; attachments: QuestAttachment[] }> {
  const source = await prisma.questDraft.findUnique({ where: { id: sourceId }, select: { body: true, attachments: true } });
  if (!source) throw new ApiError("NOT_FOUND", "가져올 퀘스트를 찾을 수 없습니다.");
  const storage = getStorageAdminClient();
  const attachments: QuestAttachment[] = [];
  for (const a of attachmentsOf(source.attachments)) {
    const path = `drafts/${draftId}/${a.path.split("/").pop()}`;
    const copied = storage ? !(await storage.storage.from(QUEST_FILE_BUCKET).copy(a.path, path)).error : false;
    attachments.push(copied ? { ...a, path } : a);
  }
  return { body: source.body, attachments };
}

// 지난 기수 = 드라이브에 원래 있던 퀘스트가 있는 기수. 앱에서 써서 드라이브에 올린 파일은 세지 않는다
// (새 기수를 쓰다가 올려도 계속 쓸 수 있게). 지난 기수에는 새 퀘스트를 만들지 않는다 — 새 기수를 추가해서 쓴다.
export function pastCohorts(groups: QuestGroup[], uploadedIds: Iterable<string | null>): Set<number> {
  const uploaded = new Set(uploadedIds);
  return new Set(groups.filter((g) => g.files.some((f) => !uploaded.has(f.id))).map((g) => g.cohort));
}

async function isPastCohort(cohort: number): Promise<boolean> {
  const [groups, drafts] = await Promise.all([listQuests(), prisma.questDraft.findMany({ select: { driveFileId: true } })]);
  return pastCohorts(groups, drafts.map((d) => d.driveFileId)).has(cohort);
}

async function requireNewCohort(cohort: number) {
  if (await isPastCohort(cohort)) {
    throw new ApiError("CONFLICT", `${cohort}기는 지난 기수라 퀘스트를 추가할 수 없습니다. 새 기수를 추가해서 작성하세요.`);
  }
}

// 새 기수를 통째로 지운다: 그 기수의 앱 작성 퀘스트 전부 + 첨부. 지난 기수는 지우지 않는다(드라이브가 원본).
// 드라이브에 올린 파일은 지우지 않는다 — 지운 뒤에는 드라이브 목록에 그 파일이 다시 보인다.
// DELETE … RETURNING 한 문장이라 원자적이고, 다시 불러도 deleted: 0으로 끝난다(멱등).
export async function deleteCohort(cohort: number) {
  if (await isPastCohort(cohort)) throw new ApiError("CONFLICT", `${cohort}기는 드라이브 자료가 있는 지난 기수라 지울 수 없습니다.`);
  const rows = await prisma.$queryRaw<{ attachments: unknown; drive_file_id: string | null }[]>`
    DELETE FROM "hr"."quest_drafts" WHERE "cohort" = ${cohort} RETURNING "attachments", "drive_file_id"`;
  const paths = rows.flatMap((r) => attachmentsOf(r.attachments).map((a) => a.path));
  const storage = getStorageAdminClient();
  if (storage && paths.length) {
    // 지우지 못해도 비공개 버킷이라 남겨 둔다(deleteDraft와 같다).
    await storage.storage.from(QUEST_FILE_BUCKET).remove(paths).catch(() => undefined);
  }
  return { cohort, deleted: rows.length, uploadedToDrive: rows.filter((r) => r.drive_file_id).length };
}

export async function createDraft(member: MemberWithOpsRoles, input: z.infer<typeof DraftCreateInput>) {
  const { basedOnDraftId, ...fields } = input;
  await requireNewCohort(input.cohort);
  let body = "";
  if (input.basedOnFileId) {
    const file = await findQuestFile(input.basedOnFileId); // 목록에 있는(=규칙을 통과한) 파일만
    body = contentToMarkdown(await getQuestContent(file.id), file);
  }
  const draft = await prisma.questDraft.create({
    data: { ...fields, basedOnFileId: basedOnDraftId ? `draft:${basedOnDraftId}` : fields.basedOnFileId, body: "", createdById: member.id, updatedById: member.id },
    select: { id: true },
  });
  const attachments: QuestAttachment[] = [];
  if (basedOnDraftId) {
    const copied = await copyDraftSource(basedOnDraftId, draft.id);
    body = copied.body;
    attachments.push(...copied.attachments);
  }

  // 박힌 그림을 첨부로 옮긴다. Storage를 못 쓰면 data URI를 그대로 둔다(화면이 data:image는 그린다).
  const { markdown, images } = extractDataImages(body);
  let finalBody = body;
  if (images.length > 0 && getStorageAdminClient()) {
    try {
      const uploaded: QuestAttachment[] = [];
      for (const img of images) {
        const att = await uploadAttachment(draft.id, `그림.${IMAGE_EXT[img.contentType] ?? "png"}`, img.contentType, img.data, img.id);
        if (att) uploaded.push(att);
      }
      attachments.push(...uploaded);
      finalBody = markdown;
    } catch (err) {
      console.error(`[quest-drafts] ${draft.id} 그림 옮기기 실패, 본문에 그대로 둔다`, err instanceof Error ? err.message : err);
    }
  }
  if (finalBody || attachments.length) {
    await prisma.questDraft.update({ where: { id: draft.id }, data: { body: finalBody, attachments: attachments as unknown as object } });
  }
  return getDraft(draft.id);
}

export async function updateDraft(member: MemberWithOpsRoles, id: string, input: z.infer<typeof DraftPatchInput>) {
  const { baseUpdatedAt, ...data } = input;
  const { count } = await prisma.questDraft.updateMany({
    where: { id, updatedAt: new Date(baseUpdatedAt) },
    data: { ...data, updatedById: member.id, updatedAt: new Date() },
  });
  if (count === 0) {
    const exists = await prisma.questDraft.findUnique({ where: { id }, select: { updatedBy: { select: { displayName: true } } } });
    if (!exists) throw new ApiError("NOT_FOUND", "퀘스트를 찾을 수 없습니다.");
    throw new ApiError("CONFLICT", `${exists.updatedBy.displayName} 님이 먼저 고쳤습니다. 새로 불러온 뒤 다시 고쳐 주세요.`);
  }
  const row = await prisma.questDraft.findUniqueOrThrow({ where: { id }, select: summarySelect });
  return toSummary(row);
}

export async function deleteDraft(id: string) {
  const row = await prisma.questDraft.findUnique({ where: { id }, select: { attachments: true } });
  if (!row) throw new ApiError("NOT_FOUND", "퀘스트를 찾을 수 없습니다.");
  await prisma.questDraft.delete({ where: { id } });
  const paths = attachmentsOf(row.attachments).map((a) => a.path);
  const storage = getStorageAdminClient();
  if (storage && paths.length) {
    // 지우지 못해도 비공개 버킷이라 남겨 둔다.
    await storage.storage.from(QUEST_FILE_BUCKET).remove(paths).catch(() => undefined);
  }
}

export async function addAttachment(id: string, file: File) {
  if (file.size > MAX_ATTACHMENT_BYTES) throw new ApiError("VALIDATION_ERROR", "첨부 파일은 20MB까지 올릴 수 있습니다.");
  if (!(await prisma.questDraft.findUnique({ where: { id }, select: { id: true } }))) throw new ApiError("NOT_FOUND", "퀘스트를 찾을 수 없습니다.");
  const att = await uploadAttachment(id, file.name.normalize("NFC"), file.type || "application/octet-stream", Buffer.from(await file.arrayBuffer()));
  if (!att) throw new ApiError("INTERNAL_ERROR", "파일 저장소가 설정되지 않아 첨부할 수 없습니다.");
  // 자동 저장과 겹쳐도 잃지 않게 배열에 덧붙이기만 한다(updatedAt은 건드리지 않는다 — 본문 충돌 검사와 무관).
  await prisma.$executeRaw`UPDATE "hr"."quest_drafts" SET "attachments" = "attachments" || ${JSON.stringify([att])}::jsonb WHERE "id" = ${id}`;
  const [signed] = await signAttachments([att]);
  return signed!;
}

// --- 드라이브에 올리기 (서비스 계정에 편집자 권한이 있을 때만) ---

export const DRIVE_NO_PERMISSION = "드라이브 편집 권한이 없어 내려받아 직접 올려 주세요.";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const DRIVE_FILES = "https://www.googleapis.com/drive/v3/files";

// 그 기수 폴더("21기 …")가 있으면 거기, 없으면 단계 루트 폴더(51.11·52.11)에 올린다.
async function targetFolder(token: string, stage: QuestKind, cohort: number): Promise<string> {
  const root = QUEST_ROOTS.find((r) => r.kind === stage)!.id;
  const params = new URLSearchParams({
    q: `'${root}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'`,
    fields: "files(id,name)",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const res = await fetch(`${DRIVE_FILES}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return root;
  const { files } = (await res.json()) as { files: { id: string; name: string }[] };
  return files.find((f) => new RegExp(`^\\s*${cohort}\\s*기`).test(f.name.normalize("NFC")))?.id ?? root;
}

export async function uploadToDrive(id: string) {
  const draft = await getDraft(id);
  // 그림은 7일짜리 서명 URL로 바꿔 넣는다. ponytail: 구글 문서가 원격 그림을 안 가져오면 링크로만 남는다 — 그림이 중요하면 .docx로 올린다.
  const signed = await signAttachments(
    draft.attachments.map(({ url: _url, ...a }) => a),
    7 * 24 * 60 * 60,
  );
  const urls = new Map(signed.map((a) => [a.id, a.url]));
  const markdown = `# ${draft.title}\n\n${draft.body.replace(/att:([0-9a-f-]{36})/g, (m, attId: string) => urls.get(attId) ?? m)}`;

  let token: string;
  try {
    token = await driveToken("https://www.googleapis.com/auth/drive");
  } catch {
    throw new ApiError("FORBIDDEN", DRIVE_NO_PERMISSION);
  }
  const boundary = `quest${crypto.randomUUID()}`;
  const metadata: Record<string, unknown> = { name: `${draft.cohort}기_${draft.stage}_${draft.track}_${draft.title}`, mimeType: "application/vnd.google-apps.document" };
  if (!draft.driveFileId) metadata.parents = [await targetFolder(token, draft.stage as QuestKind, draft.cohort)];
  const body = [
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`,
    `--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${markdown}`,
    `--${boundary}--`,
  ].join("\r\n");
  // 한 번 올렸으면 같은 파일을 새 내용으로 바꾼다(사본이 쌓이지 않게).
  const url = draft.driveFileId
    ? `${DRIVE_UPLOAD}/${draft.driveFileId}?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`
    : `${DRIVE_UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink`;
  const res = await fetch(url, {
    method: draft.driveFileId ? "PATCH" : "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (res.status === 401 || res.status === 403 || res.status === 404) throw new ApiError("FORBIDDEN", DRIVE_NO_PERMISSION);
  if (!res.ok) throw new Error(`drive upload: HTTP ${res.status} ${await res.text().catch(() => "")}`);
  const file = (await res.json()) as { id: string; webViewLink?: string };
  // updatedAt은 그대로 둔다 — 열려 있는 편집 화면의 자동 저장이 충돌로 막히지 않게.
  await prisma.$executeRaw`UPDATE "hr"."quest_drafts" SET "drive_file_id" = ${file.id} WHERE "id" = ${id}`;
  return { driveFileId: file.id, webViewLink: file.webViewLink ?? `https://docs.google.com/document/d/${file.id}/edit` };
}
