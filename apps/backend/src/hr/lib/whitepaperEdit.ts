// 백서 편집기에 줄 본문의 캐시. 본문은 블록마다 Notion을 따로 불러야 해서(백서 하나에 20번 안팎, 약 8초) 열 때마다 읽으면 느리다.
// 상세 캐시와 같은 hr.people_cache에 "whitepaper-edit:<id>"로 두고, 페이지 수정 시각이 그대로인 동안 쓴다.
// 저장(PUT)은 늘 Notion을 새로 읽어 revision을 견주므로 여기 값이 낡아도 남의 글을 덮어쓰지 않는다.
import { prisma } from "@/lib/prisma";
import { memoryGet, memorySet, singleFlight } from "./memoryCache";
import { isKept, readBody, revisionOf, withRendering, type BodyRead, type EditUnit } from "./whitepaperBody";
import { isNotionSigned, NOTION_URL_SAFE_MS, signWhitepaperImages } from "./whitepaperImages";
import { editKey, imageKeyOf, storedImagePaths, type WhitepaperBlock } from "./whitepapers";

// 편집 단위(EditUnit)의 모양이 달라지면 올린다.
const EDIT_VERSION = 1;
// Notion 수정 시각은 분 단위로 내림한 값이다. 그 분이 지난 뒤에 읽은 것만 저장해야 같은 분의 다음 수정을 놓치지 않는다.
const EDITED_MINUTE_MS = 60_000;

type EditRecord = {
  version: number;
  lastEditedTime: string;
  expiresAt: number | null; // Notion 서명 URL이 남아 있으면 그 만료 전 시각
  // jsonb는 키 순서를 바꾸므로 읽었을 때 계산한 값을 그대로 둔다.
  revision: string;
  units: EditUnit[];
};
export type EditableBody = { revision: string; units: EditUnit[] };

// 편집 단위와 보존 블록(kept)이 그리는 블록에 든 이미지·파일 전부.
type Media = { type: string; url?: string | null; storagePath?: string; imageKey?: string };
function* media(units: EditUnit[]): Generator<Media> {
  for (const u of units) {
    if (isKept(u)) yield* rendered(u.blocks ?? []);
    else {
      yield u;
      yield* media(u.children ?? []);
    }
  }
}
function* rendered(blocks: WhitepaperBlock[]): Generator<Media> {
  for (const b of blocks) {
    yield b;
    yield* rendered(b.children ?? []);
    for (const column of b.columns ?? []) yield* rendered(column);
  }
}

// 상세를 만들 때 비공개 버킷에 옮겨 둔 이미지면 그 경로로 바꾼다(Notion URL은 1시간 뒤 만료된다).
function useStoredImages(units: EditUnit[], nodes: BodyRead["nodes"], paths: Map<string, string>) {
  const keys = new Map<string, string>();
  const walk = (list: BodyRead["nodes"]) =>
    list.forEach((n) => {
      keys.set(n.block.id, imageKeyOf(n.block));
      if (n.children) walk(n.children);
    });
  walk(nodes);
  for (const m of media(units)) {
    if (m.type !== "image") continue;
    const key = m.imageKey ?? keys.get((m as { id?: string }).id ?? "");
    const path = key && isNotionSigned(m.url) ? paths.get(key) : undefined;
    delete m.imageKey;
    if (path) {
      m.storagePath = path;
      m.url = null;
    }
  }
}

// 응답용 사본: 옮겨 둔 이미지에 서명 URL을 붙인다. 하나라도 못 붙이면 null.
async function signed(record: EditRecord): Promise<EditableBody | null> {
  const units = structuredClone(record.units);
  const stored = [...media(units)].filter((m) => m.storagePath);
  const urls = await signWhitepaperImages(stored.map((m) => ({ type: "image", storagePath: m.storagePath })));
  for (const [i, m] of stored.entries()) {
    const url = (urls[i] as Media).url;
    if (!url) return null;
    m.url = url;
    delete m.storagePath;
  }
  return { revision: record.revision, units };
}

async function loadRecord(pageId: string, lastEditedTime: string): Promise<EditRecord | null> {
  const usable = (r: EditRecord | null | undefined) =>
    r?.version === EDIT_VERSION && r.lastEditedTime === lastEditedTime && (r.expiresAt === null || Date.now() < r.expiresAt) ? r : null;
  const key = editKey(pageId);
  const inMemory = usable(memoryGet<EditRecord>(key, Number.POSITIVE_INFINITY));
  if (inMemory) return inMemory;
  const row = await prisma.peopleCache.findUnique({ where: { key } });
  const record = usable(row?.data as unknown as EditRecord | undefined);
  if (record) memorySet(key, record);
  return record;
}

async function readFresh(pageId: string): Promise<{ read: BodyRead; body: EditableBody }> {
  const read = await readBody(pageId);
  return { read, body: { revision: revisionOf(read.units), units: await withRendering(read) } };
}

// lastEditedTime은 본문을 읽기 전에 받은 페이지 수정 시각이다.
export async function openBody(page: { id: string; lastEditedTime: string | null }): Promise<EditableBody> {
  const { id, lastEditedTime } = page;
  if (!lastEditedTime) return (await readFresh(id)).body;
  const cached = await loadRecord(id, lastEditedTime);
  const ready = cached && (await signed(cached));
  if (ready) return ready;
  return singleFlight(`${editKey(id)}:${lastEditedTime}`, async () => {
    const startedAt = Date.now();
    const { read, body } = await readFresh(id);
    if (startedAt - Date.parse(lastEditedTime) < EDITED_MINUTE_MS) return body;
    try {
      const units = structuredClone(body.units);
      useStoredImages(units, read.nodes, await storedImagePaths(id));
      const record: EditRecord = {
        version: EDIT_VERSION,
        lastEditedTime,
        expiresAt: [...media(units)].some((m) => isNotionSigned(m.url)) ? startedAt + NOTION_URL_SAFE_MS : null,
        revision: body.revision,
        units,
      };
      const key = editKey(id);
      const data = record as unknown as object;
      await prisma.peopleCache.upsert({
        where: { key },
        create: { key, data, fetchedAt: new Date(startedAt) },
        update: { data, fetchedAt: new Date(startedAt) },
      });
      memorySet(key, record);
    } catch (err) {
      console.error("[whitepapers/body] 편집 본문을 저장해 두지 못했습니다", err); // 편집은 그대로 연다.
    }
    return body;
  });
}
