// 노션 People DB 페이지 아이콘: 그핵드인 사진이 있으면 그 사진을 동그랗게, 없으면 기본 사람 아이콘.
// 비었거나 기본 아이콘이거나 여기서 만든 것만 바꾼다 — 사람이 올린 그림·고른 이모지는 그대로 둔다.
// 10분마다 명단을 읽을 때 같이 돈다(portal/lib/notionMemberSync.ts). 파일 이름에 사진 주소의 해시를 넣어, 사진이 바뀌었을 때만 다시 만든다.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { callNotionRateLimited, getNotionClient } from "./notion";
import { getStorageAdminClient, PROFILE_IMAGE_BUCKET, publicImageUrl } from "./profileImage";
import { uploadPublicImage } from "./projectIcons";

const FOLDER = "person-icons";
const SIZE = 280;
const MAX_PER_RUN = 20;
// 노션이 기본 사람 아이콘(회색)으로 바꿔 저장한다.
export const DEFAULT_PERSON_ICON = { type: "external" as const, external: { url: "https://www.notion.so/icons/user_gray.svg" } };

type Icon = { type?: string; icon?: { name?: string }; external?: { url?: string } } | null;
export type PersonIcon = { notionPageId: string; icon: Icon };

const iconTag = (photo: string) => createHash("sha1").update(photo).digest("hex").slice(0, 12);

/** 무엇으로 바꿀지: 사진 주소, "default", 또는 그대로(null). */
export function nextPersonIcon(icon: Icon, photo: string | null): string | null {
  if (!icon) return photo ?? "default";
  if (icon.type === "icon" && icon.icon?.name === "user") return photo;
  const url = icon.type === "external" ? (icon.external?.url ?? "") : "";
  if (!url.includes(`/${PROFILE_IMAGE_BUCKET}/${FOLDER}/`)) return null;
  return photo && !url.includes(iconTag(photo)) ? photo : null;
}

export async function roundPhoto(source: Buffer): Promise<Buffer> {
  const r = SIZE / 2;
  const circle = Buffer.from(`<svg width="${SIZE}" height="${SIZE}"><circle cx="${r}" cy="${r}" r="${r}"/></svg>`);
  return sharp(source).rotate().resize(SIZE, SIZE, { fit: "cover" }).ensureAlpha().composite([{ input: circle, blend: "dest-in" }]).png().toBuffer();
}

/** 바꾼 사람 수. */
export async function syncPersonIcons(pages: PersonIcon[], limit = MAX_PER_RUN): Promise<number> {
  // 로컬 Supabase 주소를 Notion에 쓰면 남들에게 깨져 보인다.
  if (!getStorageAdminClient() || !publicImageUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)) return 0;
  const profiles = await prisma.profile.findMany({ select: { notionPageId: true, profileImageUrl: true } });
  const photos = new Map(profiles.map((p) => [p.notionPageId, p.profileImageUrl]));
  const targets = pages.flatMap(({ notionPageId, icon }) => {
    const next = nextPersonIcon(icon, photos.get(notionPageId) ?? null);
    return next ? [{ notionPageId, next }] : [];
  });
  const notion = getNotionClient();
  let count = 0;
  for (const { notionPageId, next } of targets.slice(0, limit)) {
    try {
      let icon = DEFAULT_PERSON_ICON;
      if (next !== "default") {
        const res = await fetch(next, { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`사진 HTTP ${res.status}`);
        const image = await roundPhoto(Buffer.from(await res.arrayBuffer()));
        const url = await uploadPublicImage(`${FOLDER}/${notionPageId}-${iconTag(next)}-${Date.now().toString(36)}.png`, image, "image/png");
        icon = { type: "external", external: { url } };
      }
      await callNotionRateLimited(() => notion.pages.update({ page_id: notionPageId, icon }));
      count++;
    } catch (err) {
      console.error(`[person-icons] ${notionPageId} 아이콘을 바꾸지 못했습니다`, err);
    }
  }
  return count;
}
