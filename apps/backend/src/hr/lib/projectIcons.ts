// 프로젝트(Notion Projects DB) 페이지 아이콘을 기업 로고로 맞춘다. 로고를 못 구하면 기본 폴더(📁)로 둔다.
// 폴더이거나 비어 있는 아이콘만 바꾼다 — 사람이 고른 이모지나 올린 그림은 건드리지 않는다.
//
// 백서 목록을 Notion에서 다시 만들 때 뒤에서 조금씩 돈다(whitepapers.ts). 그래서 앱에서 만든 프로젝트도,
// Notion에서 직접 만든 프로젝트도 같은 길로 로고가 붙는다. 로고가 없던 프로젝트는 기업 웹 주소나
// 썸네일이 바뀌었을 때만 다시 시도한다(hr.people_cache "project-icons": 페이지 ID → 시도한 재료).
import { logoDomain, companyLogoSelect } from "@/dh/lib/companyLogo";
import { prisma } from "@/lib/prisma";
import { mergeCacheRecord } from "./dbCache";
import { callNotionRateLimited, getNotionClient } from "./notion";
import { getStorageAdminClient, PROFILE_IMAGE_BUCKET, publicImageUrl } from "./profileImage";
import { companyIconImage } from "./projectIconImage";

const STORE_KEY = "project-icons";
const MAX_PER_RUN = 8;
export const DEFAULT_ICON = "📁";

type NotionIcon = { type?: string; emoji?: string } | null | undefined;
export type IconPage = { notionPageId: string; icon: NotionIcon };

/** 바꿔도 되는 아이콘인가: 비었거나 폴더 이모지. */
export const isReplaceableIcon = (icon: NotionIcon) => !icon || (icon.type === "emoji" && ["📁", "📂"].includes(icon.emoji ?? ""));

const idKey = (id: string) => id.replace(/-/g, "");

let running = false;

export function scheduleProjectIcons(pages: IconPage[], thumbnails: () => Promise<Map<string, string>>): void {
  const targets = pages.filter((page) => isReplaceableIcon(page.icon));
  if (!targets.length || running) return;
  running = true;
  void syncProjectIcons(targets, thumbnails)
    .catch((err) => console.error("[project-icons] 실패", err))
    .finally(() => {
      running = false;
    });
}

export async function syncProjectIcons(
  targets: IconPage[],
  thumbnails: () => Promise<Map<string, string>>,
  limit = MAX_PER_RUN,
): Promise<{ logo: number; folder: number }> {
  const done = { logo: 0, folder: 0 };
  const storage = getStorageAdminClient();
  // 로컬 Supabase 주소를 Notion에 쓰면 남들에게 깨져 보인다(profileImage.ts publicImageUrl).
  if (!storage || !publicImageUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)) return done;

  const [row, thumbnailById, projects] = await Promise.all([
    prisma.peopleCache.findUnique({ where: { key: STORE_KEY } }),
    thumbnails(),
    prisma.pastProject.findMany({
      where: { notionPageId: { not: null } },
      select: { notionPageId: true, company: { select: companyLogoSelect } },
    }),
  ]);
  const tried = (row?.data ?? {}) as Record<string, string>;
  const domains = new Map(projects.map((p) => [idKey(p.notionPageId!), logoDomain(p.company)]));
  const notion = getNotionClient();

  let count = 0;
  for (const { notionPageId, icon } of targets) {
    if (count >= limit) break;
    const domain = domains.get(idKey(notionPageId)) ?? null;
    const thumbnailUrl = thumbnailById.get(notionPageId) ?? null;
    const source = `${domain ?? ""}|${thumbnailUrl ?? ""}`;
    if (tried[notionPageId] === source) continue;
    count++;
    try {
      const image = await companyIconImage({ domain, thumbnailUrl });
      if (image) {
        const path = `project-icons/${notionPageId}-${Date.now().toString(36)}.png`;
        const bucket = storage.storage.from(PROFILE_IMAGE_BUCKET);
        const { error } = await bucket.upload(path, image, { contentType: "image/png", cacheControl: "31536000" });
        if (error) throw error;
        const url = bucket.getPublicUrl(path).data.publicUrl;
        await callNotionRateLimited(() => notion.pages.update({ page_id: notionPageId, icon: { type: "external", external: { url } } }));
        done.logo++;
      } else {
        if (icon?.emoji !== DEFAULT_ICON)
          await callNotionRateLimited(() => notion.pages.update({ page_id: notionPageId, icon: { type: "emoji", emoji: DEFAULT_ICON } }));
        done.folder++;
      }
      await mergeCacheRecord(STORE_KEY, { [notionPageId]: source });
    } catch (err) {
      // 기록하지 않는다 — 다음 목록 재구성 때 다시 시도한다.
      console.error(`[project-icons] ${notionPageId} 아이콘을 바꾸지 못했습니다`, err);
    }
  }
  return done;
}
