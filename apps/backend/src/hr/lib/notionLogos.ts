// Notion 페이지에 기업 로고를 채운다(갤러리 보기가 비어 보이지 않게). 백서 목록을 다시 만들 때 뒤에서 조금씩 돈다.
//   프로젝트(27.1Q부터): 본문 맨 앞이 이미지가 아니면 같은 기업의 썸네일을 맨 앞 블록으로 넣는다.
//   모든 프로젝트: "썸네일" 속성에 어드민과 같은 썸네일. 노션 갤러리가 이 속성을 표지로 써서 두 화면의 그림이 같다.
//   기업(Companies DB): 아이콘, 본문 맨 앞 이미지, "로고" 속성.
// 사람이 넣은 것은 건드리지 않고, 사람이 지운 것은 다시 넣지 않는다. 기업의 로고가 바뀌면 여기서 넣은 것만 따라 바꾼다.
// 기록은 hr.people_cache "notion-logos"(페이지 ID → LogoRecord).
import { companyLogoSelect, logoDomain } from "@/dh/lib/companyLogo";
import { prisma } from "@/lib/prisma";
import { companyLogoUrl } from "./companyLogos";
import { canSyncInBackground } from "./backgroundSync";
import { mergeCacheRecord } from "./dbCache";
import { makeThumbnail } from "./logoThumbnail";
import { callNotionRateLimited, extractPropertyText, getNotionClient } from "./notion";
import { insertFirstImage } from "./notionUpload";
import { getStorageAdminClient, isOurImage, publicImageUrl } from "./profileImage";
import { companyIconImage, download } from "./projectIconImage";
import { isReplaceableIcon, setLogoIcon, uploadPublicImage, type IconPage } from "./projectIcons";
import { getCompaniesSchema } from "./projectNotion";

const STORE_KEY = "notion-logos";
const LOCK_KEY = "notion-logos-lock";
const MAX_PER_RUN = 6;
// 모양 규칙(썸네일·아이콘)이 바뀌면 올린다.
const STYLE = 1;
const LOGO_PROPERTY = "로고";
export const COVER_PROPERTY = "썸네일"; // Projects DB
const MAX_COVERS_PER_RUN = 30;
const HOMEPAGE_PROPERTY = "홈페이지";
const COMPANY_DEFAULT_ICON = "💼"; // Companies DB 템플릿의 기본 아이콘 — 고른 것이 아니라 비어 있는 것으로 본다
const SETTLE_MS = 2 * 60 * 1000; // 막 만든 페이지는 만든 사람·앱이 아직 채우는 중이다
const RETRY_MS = 24 * 60 * 60 * 1000;

type LogoRecord = {
  source: string; // 무엇으로 만들었는지 — 바뀌면 다시 본다
  block?: string | null; // 여기서 넣은 첫 블록. null이면 사람이 이미 이미지를 넣어 둔 페이지
  logo?: boolean; // "로고" 속성을 한 번 채웠다
  failedAt?: number;
};

export type ProjectLogoPage = { notionPageId: string; createdTime: string };
/** url: 지금 "썸네일" 속성에 든 그림. 여기서 넣은 것은 모두 external이라, 사람이 올린 파일(custom)은 그대로 둔다. */
export type ProjectCover = { notionPageId: string; url: string | null; custom: boolean };
export type LogoSync = {
  covers: ProjectCover[];
  /** 로고를 넣을 프로젝트(27.1Q부터). */
  projects: ProjectLogoPage[];
  /** 최신 분기순 프로젝트 ID — 기업의 썸네일을 고르는 순서. */
  order: string[];
  thumbnails: () => Promise<Map<string, string>>;
};

const settled = (createdTime: string) => Date.now() - Date.parse(createdTime) > SETTLE_MS;
const idKey = (id: string) => id.replace(/-/g, "");
/** 이름 비교용: "S-OIL (WIP)" → "s-oil". */
export const companyKey = (name: string) => name.replace(/\s*\(WIP\)\s*$/i, "").replace(/\s+/g, "").toLowerCase();

/** 다시 볼 것이 없는 페이지인가. 실패한 페이지는 하루 뒤에 다시 시도한다. */
export function isDone(rec: LogoRecord | undefined, source: string, now = Date.now()): boolean {
  return rec?.source === source && (!rec.failedAt || now - rec.failedAt < RETRY_MS);
}

let running = false;

export function scheduleNotionLogos(sync: LogoSync): void {
  if (running || !canSyncInBackground()) return;
  running = true;
  void syncNotionLogos(sync)
    .catch((err) => console.error("[notion-logos] 실패", err))
    .finally(() => {
      running = false;
    });
}

// 서버 인스턴스 둘이 같이 돌면 이미지가 두 번 들어간다 — 한 번에 하나만. 죽은 인스턴스의 자물쇠는 10분 뒤 풀린다.
async function withLock<T>(run: () => Promise<T>): Promise<T | null> {
  const claimed = await prisma.$executeRaw`
    INSERT INTO "hr"."people_cache" ("key", "data", "fetched_at") VALUES (${LOCK_KEY}, '{}'::jsonb, now())
    ON CONFLICT ("key") DO UPDATE SET "fetched_at" = now() WHERE "people_cache"."fetched_at" < now() - interval '10 minutes'`;
  if (!claimed) return null;
  try {
    return await run();
  } finally {
    await prisma.peopleCache.deleteMany({ where: { key: LOCK_KEY } });
  }
}

/** 바꾼 페이지 수. 다른 인스턴스가 도는 중이면 null. */
export async function syncNotionLogos(sync: LogoSync, limit = MAX_PER_RUN): Promise<number | null> {
  // 로컬 Supabase 주소를 Notion에 쓰면 남들에게 깨져 보인다.
  if (!getStorageAdminClient() || !publicImageUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)) return 0;
  return withLock(async () => {
    const [row, thumbnails] = await Promise.all([prisma.peopleCache.findUnique({ where: { key: STORE_KEY } }), sync.thumbnails()]);
    const store = (row?.data ?? {}) as Record<string, LogoRecord>;
    let count = await syncCovers(sync.covers, thumbnails);
    limit += count; // 속성만 바꾸는 가벼운 일이라 아래 한도에서 빼 준다
    // 한 페이지의 실패가 나머지를 막지 않게, 실패도 적어 두고 넘어간다.
    const visit = async (pageId: string, source: string, fill: (rec: LogoRecord) => Promise<void>) => {
      if (count >= limit || isDone(store[pageId], source)) return;
      count++;
      const { failedAt: _, ...previous } = store[pageId] ?? { source };
      const rec: LogoRecord = { ...previous, source };
      try {
        await fill(rec);
      } catch (err) {
        console.error(`[notion-logos] ${pageId} 로고를 채우지 못했습니다`, err);
        rec.failedAt = Date.now();
      }
      await mergeCacheRecord(STORE_KEY, { [pageId]: rec });
    };

    for (const page of sync.projects) {
      const url = thumbnails.get(page.notionPageId);
      if (!url || !settled(page.createdTime)) continue;
      await visit(page.notionPageId, `${STYLE}|${url}`, (rec) => putFirstImage(page.notionPageId, url, rec));
    }

    const domains = await companyDomains();
    for (const company of await companyPages()) {
      if (!settled(company.createdTime)) continue;
      const related = new Set(company.projectIds.map(idKey));
      const project = sync.order.find((id) => related.has(idKey(id)) && thumbnails.has(id));
      const thumbnailUrl = (project && thumbnails.get(project)) ?? companyLogoUrl(company.name.replace(/\s*\(WIP\)\s*$/i, ""));
      const domain = company.homepage ?? domains.get(companyKey(company.name)) ?? null;
      // 사람이 올린 로고. 서명 URL은 볼 때마다 달라져 경로만 비교한다.
      const uploaded = company.logoUrl && !isOurImage(company.logoUrl) ? company.logoUrl : null;
      const source = [STYLE, domain ?? "", thumbnailUrl ?? uploaded?.split("?")[0] ?? ""].join("|");
      await visit(company.notionPageId, source, async (rec) => {
        const card = thumbnailUrl ?? (await companyCard(company.notionPageId, uploaded, domain));
        if (card) {
          await putFirstImage(company.notionPageId, card, rec);
          // 비어 있으면 한 번 채우고, 그 뒤로는 여기서 넣은 것일 때만 바꾼다.
          if (company.logoUrl ? isOurImage(company.logoUrl) : !rec.logo) await writeFile(company.notionPageId, LOGO_PROPERTY, `${company.name} 로고`, card);
          rec.logo = true;
        }
        const icon = company.icon;
        if (isReplaceableIcon(icon) || (icon?.type === "emoji" && icon.emoji === COMPANY_DEFAULT_ICON))
          await setLogoIcon({ notionPageId: company.notionPageId, icon }, { domain, thumbnailUrl: card });
      });
    }
    return count;
  });
}

type FilesValue = { type?: string; files?: { type?: string; external?: { url: string } }[] };

/** Projects DB 행의 "썸네일" 속성. 속성이 없으면 null. */
export function projectCover(notionPageId: string, props: Record<string, unknown>): ProjectCover | null {
  const value = props[COVER_PROPERTY] as FilesValue | undefined;
  if (value?.type !== "files") return null;
  const file = value.files?.[0];
  return { notionPageId, url: file?.external?.url ?? null, custom: Boolean(file && !file.external) };
}

async function syncCovers(covers: ProjectCover[], thumbnails: Map<string, string>): Promise<number> {
  const stale = covers.filter((c) => !c.custom && thumbnails.has(c.notionPageId) && thumbnails.get(c.notionPageId) !== c.url);
  let count = 0;
  for (const { notionPageId } of stale.slice(0, MAX_COVERS_PER_RUN)) {
    try {
      await writeFile(notionPageId, COVER_PROPERTY, "썸네일", thumbnails.get(notionPageId)!);
      count++;
    } catch (err) {
      console.error(`[notion-logos] ${notionPageId} 썸네일 속성을 쓰지 못했습니다`, err);
    }
  }
  return count;
}

async function putFirstImage(pageId: string, url: string, rec: LogoRecord): Promise<void> {
  if (rec.block === null) return;
  const notion = getNotionClient();
  if (rec.block) {
    const blockId = rec.block;
    // 사람이 지운 블록이면 그대로 둔다.
    await callNotionRateLimited(() => notion.blocks.update({ block_id: blockId, image: { external: { url } } })).catch((err: { code?: string }) => {
      if (err.code !== "object_not_found" && err.code !== "validation_error") throw err;
    });
    return;
  }
  const children = await callNotionRateLimited(() => notion.blocks.children.list({ block_id: pageId, page_size: 1 }));
  const first = children.results[0];
  rec.block = first && "type" in first && first.type === "image" ? null : await insertFirstImage(pageId, url);
}

// 프로젝트 썸네일이 없는 기업의 로고 카드: 사람이 올린 로고 → 사이트 아이콘. 못 구하면 null.
async function companyCard(pageId: string, uploaded: string | null, domain: string | null): Promise<string | null> {
  const logo = (uploaded && (await download(uploaded))) || (await companyIconImage({ domain, thumbnailUrl: null }));
  if (!logo) return null;
  const { image } = await makeThumbnail(logo, 640, 360, undefined, true);
  return uploadPublicImage(`company-logos/${pageId}-${Date.now().toString(36)}.jpg`, image, "image/jpeg");
}

async function writeFile(pageId: string, property: string, name: string, url: string): Promise<void> {
  const notion = getNotionClient();
  await callNotionRateLimited(() =>
    notion.pages.update({
      page_id: pageId,
      properties: { [property]: { files: [{ type: "external", name: name.slice(0, 100), external: { url } }] } },
    }),
  );
}

async function companyDomains(): Promise<Map<string, string>> {
  const companies = await prisma.company.findMany({ select: { name: true, aliases: true, ...companyLogoSelect } });
  const out = new Map<string, string>();
  for (const company of companies) {
    const domain = logoDomain(company);
    if (domain) for (const name of [...company.aliases, company.name]) out.set(companyKey(name), domain);
  }
  return out;
}

type CompanyPage = {
  notionPageId: string;
  name: string;
  createdTime: string;
  icon: IconPage["icon"];
  projectIds: string[];
  logoUrl: string | null;
  homepage: string | null;
};

async function companyPages(): Promise<CompanyPage[]> {
  const schema = await getCompaniesSchema();
  if (!schema) return [];
  const notion = getNotionClient();
  const out: CompanyPage[] = [];
  let cursor: string | undefined;
  do {
    const page = await callNotionRateLimited(() =>
      notion.databases.query({ database_id: schema.link.databaseId, start_cursor: cursor, page_size: 100 }),
    );
    for (const row of page.results) {
      if (!("properties" in row) || !("created_time" in row)) continue;
      const props = row.properties as Record<string, { type: string; relation?: { id: string }[]; files?: { file?: { url: string }; external?: { url: string } }[] }>;
      const name = extractPropertyText(props[schema.titleProperty]);
      const logo = props[LOGO_PROPERTY]?.files?.[0];
      if (!name || props[LOGO_PROPERTY]?.type !== "files") continue;
      out.push({
        notionPageId: row.id,
        name,
        createdTime: row.created_time,
        icon: row.icon as IconPage["icon"],
        projectIds: Object.values(props).flatMap((p) => p.relation?.map((r) => r.id) ?? []),
        logoUrl: logo?.file?.url ?? logo?.external?.url ?? null,
        homepage: extractPropertyText(props[HOMEPAGE_PROPERTY]),
      });
    }
    cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
  } while (cursor);
  return out;
}
