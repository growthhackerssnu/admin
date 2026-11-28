import mammoth from "mammoth";
import { prisma } from "@/lib/prisma";
import { memoryGet, memorySet, singleFlight } from "./memoryCache";
import { getStorageAdminClient } from "./profileImage";
import { DRIVE, EXPORT_AS_PDF, driveToken, findQuestFile, type QuestFile } from "./quests";

// 퀘스트 파일을 앱 안에서 바로 읽게 미리 바꿔 두고 캐시한다(/hr/quests 읽기 화면).
//
// 왜: 예전엔 누를 때마다 드라이브에서 원본을 받아 PDF·docx로 내려줬다 — 구글 문서 PDF
// 내보내기 2~3초, 디자인된 PDF는 2~20MB라 3~12초. 지금은
// - 구글 문서 → 드라이브 마크다운 내보내기, docx → mammoth로 HTML(표를 살리려고 — 마크다운 변환은
//   표를 문단으로 풀어 버린다. 화면이 DOMPurify로 거른 뒤 그린다), ipynb → 셀 목록,
//   코드·텍스트 → 코드 블록. 결과를 hr.people_cache에 "quest:<id>:<수정 시각>" 키로 둔다
//   (원본이 바뀌면 키가 달라져 새로 만든다. 옛 키는 남지만 파일당 수십 KB라 그냥 둔다).
// - PDF·이미지·hwp·zip 같은 바이너리는 비공개 Storage 버킷에 한 번 복사해 두고, 열 때
//   1시간짜리 서명 URL을 준다(브라우저가 Storage에서 바로 받는다). service_role 키가 없거나
//   복사에 실패하면 url 없이 주고, 화면은 예전 프록시(/quests/files/:id)로 받는다.
// - 목록을 볼 때 아직 안 바꾼 파일을 뒤에서 몇 개씩 바꿔 둔다(warmQuestContent) — 첫 클릭도 캐시에서 나가게.

export const QUEST_FILE_BUCKET = "hr-quest-files";
const SIGNED_URL_SECONDS = 60 * 60;
// 이보다 큰 변환 결과는 DB에 넣지 않고 원본으로 준다(이미지가 많이 박힌 문서 등).
const MAX_MARKDOWN_CHARS = 4_000_000;
const MAX_TEXT_BYTES = 512 * 1024;
const MAX_OUTPUT_CHARS = 5_000;

export type NotebookCell = { kind: "markdown" | "code"; source: string; output?: string };

type Stored =
  | { format: "markdown"; markdown: string }
  | { format: "html"; html: string }
  | { format: "notebook"; cells: NotebookCell[] }
  | { format: "pdf" | "image" | "download"; storagePath: string; filename: string };

export type QuestContent =
  | { format: "markdown"; markdown: string }
  | { format: "html"; html: string }
  | { format: "notebook"; cells: NotebookCell[] }
  // url이 없으면 프록시(/api/v1/quests/files/:id)로 받는다.
  | { format: "pdf" | "image" | "download"; url: string | null; filename: string };

type CacheRecord = { version: 2; content: Stored };

const cacheKey = (f: QuestFile) => `quest:${f.id}:${f.modifiedTime}`;

// --- 순수 변환 ---

// ipynb(JSON) → 셀. 출력은 글자만(이미지 출력은 뺀다) 앞부분만 남긴다.
export function notebookCells(json: string): NotebookCell[] {
  const nb = JSON.parse(json) as { cells?: { cell_type: string; source: string | string[]; outputs?: unknown[] }[] };
  if (!Array.isArray(nb.cells)) throw new Error("ipynb cells 없음");
  const text = (v: unknown) => (Array.isArray(v) ? v.join("") : typeof v === "string" ? v : "");
  return nb.cells
    .filter((c) => c.cell_type === "markdown" || c.cell_type === "code")
    .map((c) => {
      const source = text(c.source);
      if (c.cell_type === "markdown") return { kind: "markdown" as const, source };
      const output = (c.outputs ?? [])
        .map((o) => {
          const out = o as { text?: unknown; data?: { "text/plain"?: unknown }; ename?: string; evalue?: string };
          return text(out.text) || text(out.data?.["text/plain"]) || (out.ename ? `${out.ename}: ${out.evalue ?? ""}` : "");
        })
        .join("")
        .slice(0, MAX_OUTPUT_CHARS);
      return output ? { kind: "code" as const, source, output } : { kind: "code" as const, source };
    })
    .filter((c) => c.source.trim() || c.output);
}

const CODE_LANG: { [ext: string]: string } = { py: "python", cpp: "cpp", c: "c", java: "java", js: "javascript", r: "r", sql: "sql", json: "json", txt: "" };

// 코드·텍스트 파일 → 마크다운 코드 블록. 본문에 ``` 가 있어도 깨지지 않게 울타리를 늘린다.
export function codeMarkdown(text: string, ext: string): string {
  if (ext === "md") return text;
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${CODE_LANG[ext] ?? ""}\n${text.replace(/\n$/, "")}\n${fence}`;
}

const extOf = (name: string) => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1]?.toLowerCase() ?? "";

// --- 드라이브 → 변환 ---

async function drive(path: string): Promise<Response> {
  const res = await fetch(`${DRIVE}/${path}`, { headers: { Authorization: `Bearer ${await driveToken()}` } });
  if (!res.ok) throw new Error(`drive ${path.split("?")[0]}: HTTP ${res.status}`);
  return res;
}

const media = (f: QuestFile) => drive(`${f.id}?alt=media&supportsAllDrives=true`);
const DOC = "application/vnd.google-apps.document";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

async function convert(f: QuestFile): Promise<Stored | null> {
  const ext = extOf(f.name);
  try {
    if (f.mimeType === DOC) {
      const md = await drive(`${f.id}/export?mimeType=text/markdown`)
        .catch(() => drive(`${f.id}/export?mimeType=text/plain`))
        .then((r) => r.text());
      if (md.length <= MAX_MARKDOWN_CHARS) return { format: "markdown", markdown: md };
    } else if (ext === "docx" || f.mimeType === DOCX) {
      // "면접대본_뷰티_DA"처럼 확장자 없이 올라간 docx도 있어 mimeType도 본다.
      const buffer = Buffer.from(await (await media(f)).arrayBuffer());
      // 그림은 data URI로 박힌다.
      const { value } = await mammoth.convertToHtml({ buffer });
      if (value.trim() && value.length <= MAX_MARKDOWN_CHARS) return { format: "html", html: value };
    } else if (ext === "ipynb") {
      return { format: "notebook", cells: notebookCells(await (await media(f)).text()) };
    } else if (ext === "md" || Object.hasOwn(CODE_LANG, ext)) {
      const buffer = Buffer.from(await (await media(f)).arrayBuffer());
      if (buffer.length <= MAX_TEXT_BYTES) return { format: "markdown", markdown: codeMarkdown(buffer.toString("utf8"), ext) };
    }
  } catch (err) {
    // 변환이 안 되면 원본(Storage 복사본)으로 준다.
    console.error(`[quest-content] ${f.id} 변환 실패, 원본으로 대체`, err instanceof Error ? err.message : err);
  }
  return copyToStorage(f);
}

// --- 바이너리 → 비공개 Storage ---

let bucketReady: Promise<void> | null = null;

export function ensureBucket(storage: NonNullable<ReturnType<typeof getStorageAdminClient>>): Promise<void> {
  bucketReady ??= storage.storage
    .createBucket(QUEST_FILE_BUCKET, { public: false })
    .then(({ error }) => {
      if (error && !/already exists|duplicate/i.test(error.message)) throw error;
    })
    .catch((err: unknown) => {
      bucketReady = null;
      throw err;
    });
  return bucketReady;
}

async function copyToStorage(f: QuestFile): Promise<Stored | null> {
  const storage = getStorageAdminClient();
  if (!storage) return null;
  const asPdf = EXPORT_AS_PDF.has(f.mimeType);
  const contentType = asPdf ? "application/pdf" : f.mimeType;
  const format = contentType === "application/pdf" ? "pdf" : contentType.startsWith("image/") ? "image" : "download";
  const filename = asPdf ? `${f.name}.pdf` : f.name;
  try {
    await ensureBucket(storage);
    const res = asPdf ? await drive(`${f.id}/export?mimeType=application/pdf`) : await media(f);
    // 경로는 ASCII로(Storage 키 제한). 수정 시각을 넣어 원본이 바뀌면 새 경로가 된다.
    const storagePath = `${f.id}/${f.modifiedTime.replace(/[^0-9]/g, "")}${asPdf ? ".pdf" : extOf(f.name) ? `.${extOf(f.name)}` : ""}`;
    const { error } = await storage.storage
      .from(QUEST_FILE_BUCKET)
      .upload(storagePath, Buffer.from(await res.arrayBuffer()), { contentType, upsert: true, cacheControl: "31536000" });
    if (error) throw error;
    return { format, storagePath, filename };
  } catch (err) {
    console.error(`[quest-content] ${f.id} Storage 복사 실패`, err instanceof Error ? err.message : err);
    return null;
  }
}

// --- 캐시 ---

async function loadRecord(key: string): Promise<CacheRecord | null> {
  const inMemory = memoryGet<CacheRecord>(key, Number.POSITIVE_INFINITY);
  if (inMemory) return inMemory;
  const row = await prisma.peopleCache.findUnique({ where: { key } });
  const record = row?.data as unknown as CacheRecord | undefined;
  if (record?.version !== 2) return null;
  memorySet(key, record);
  return record;
}

function build(f: QuestFile): Promise<CacheRecord | null> {
  const key = cacheKey(f);
  return singleFlight(key, async () => {
    const content = await convert(f);
    if (!content) return null; // Storage를 못 쓰는 경우 — 저장하지 않고 다음에 다시 시도
    const record: CacheRecord = { version: 2, content };
    await prisma.peopleCache.upsert({
      where: { key },
      create: { key, data: record as unknown as object, fetchedAt: new Date() },
      update: { data: record as unknown as object, fetchedAt: new Date() },
    });
    memorySet(key, record);
    return record;
  });
}

async function present(f: QuestFile, stored: Stored | undefined): Promise<QuestContent> {
  if (!stored) {
    const asPdf = EXPORT_AS_PDF.has(f.mimeType) || f.mimeType === "application/pdf";
    return { format: asPdf ? "pdf" : f.mimeType.startsWith("image/") ? "image" : "download", url: null, filename: f.name };
  }
  if (stored.format === "markdown" || stored.format === "html" || stored.format === "notebook") return stored;
  const storage = getStorageAdminClient();
  const { data } = storage
    ? await storage.storage
        .from(QUEST_FILE_BUCKET)
        .createSignedUrl(stored.storagePath, SIGNED_URL_SECONDS, stored.format === "download" ? { download: stored.filename } : undefined)
    : { data: null };
  return { format: stored.format, url: data?.signedUrl ?? null, filename: stored.filename };
}

export async function getQuestContent(id: string): Promise<QuestContent> {
  const file = await findQuestFile(id);
  const record = (await loadRecord(cacheKey(file))) ?? (await build(file));
  return present(file, record?.content);
}

// 목록을 볼 때 부른다. 아직 캐시에 없는 파일을 동시에 3개씩 뒤에서 바꿔 둔다. 한 번 확인·시도한
// 키는 이 인스턴스가 기억해 두어 목록 요청마다 DB를 다시 보지 않는다.
// ponytail: Cloud Run이 응답 뒤 CPU를 줄이면 느리게 돈다 — 다음 요청 때 이어서 돈다. 부족하면 스크립트·크론으로 미리 돌린다.
const warmed = new Set<string>();
const WARM_CONCURRENCY = 3;

export function warmQuestContent(files: QuestFile[]): void {
  const pending = files.filter((f) => !warmed.has(cacheKey(f)));
  if (pending.length === 0) return;
  void singleFlight("quest-content:warm", async () => {
    const keys = pending.map(cacheKey);
    const have = new Set(
      (await prisma.peopleCache.findMany({ where: { key: { in: keys } }, select: { key: true } })).map((r) => r.key),
    );
    keys.forEach((k) => have.has(k) && warmed.add(k));
    const queue = pending.filter((f) => !have.has(cacheKey(f)));
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        // 실패해도 이 인스턴스에선 다시 미리 바꾸지 않는다(누르면 그때 다시 시도한다).
        await build(f).catch(() => null);
        warmed.add(cacheKey(f));
      }
    };
    await Promise.all(Array.from({ length: WARM_CONCURRENCY }, worker));
  }).catch((err) => console.error("[quest-content] 미리 변환 실패", err));
}
