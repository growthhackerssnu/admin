// 크리에이터링크(옛 ghsnu.com)·구글이 들고 있는 원본 이미지를 홈페이지 전용 공개 버킷 site-assets로 옮긴다.
// mirrorSiteImages.ts(복제 페이지 HTML)와 importBoards.ts(공지·FAQ 본문)가 같이 쓴다.
//   - 저장: site-assets/site/<원본 주소 해시>.<확장자>(버킷이 없으면 만든다). 150KB가 넘으면 긴 변 1600px로 줄여 올린다
//     (사진 원본이 장당 5~7MB라 Supabase egress 한도를 넘긴 일이 있다, 2026-12).
//   - 같은 주소는 같은 경로라 다시 돌려도 이미 올린 건 건너뛴다.
//   - 이미지가 아닌 응답이나 받기 실패한 주소는 결과에서 빠진다(호출하는 쪽이 원래 주소를 그대로 둔다).
import { createHash } from "node:crypto";
import sharp from "sharp";
import { getStorageAdminClient } from "@/hr/lib/profileImage";

const BUCKET = "site-assets";
const PREFIX = "site";
export const URL_PATTERN =
  /(?:https?:)?\/\/(?:lh3\.googleusercontent\.com|storage\.googleapis\.com|i\.addblock\.net|ghsnu\.com)\/[^\s"'()<>&,\\]+/g;
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

/** 큰 그림만 줄인다. 투명한 그림은 WebP, 아니면 JPEG. 움직이는 그림·SVG와 줄여도 별 차이 없는 그림은 그대로. */
async function shrink(body: Buffer, type: string): Promise<{ body: Buffer; type: string }> {
  if (body.length <= 150_000 || !["image/jpeg", "image/png", "image/webp"].includes(type)) return { body, type };
  const meta = await sharp(body, { animated: true }).metadata();
  if ((meta.pages ?? 1) > 1) return { body, type };
  const resized = sharp(body).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true });
  const transparent = meta.hasAlpha && !(await sharp(body).stats()).isOpaque;
  const out = transparent ? await resized.webp({ quality: 82 }).toBuffer() : await resized.jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  return out.length < body.length * 0.75 ? { body: out, type: transparent ? "image/webp" : "image/jpeg" } : { body, type };
}

/** 원본 주소 → 옮긴 공개 주소. dryRun이면 올리지 않고 이미 올라간 것만 돌려준다. */
export async function mirrorImages(urls: Iterable<string>, { dryRun = false } = {}) {
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("NEXT_PUBLIC_SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY가 필요합니다(.env.local).");

  const { data: bucket } = await storage.storage.getBucket(BUCKET);
  if (!bucket && !dryRun) {
    const { error } = await storage.storage.createBucket(BUCKET, {
      public: true,
      allowedMimeTypes: Object.keys(EXT),
      fileSizeLimit: "20MB",
    });
    if (error) throw error;
    console.log(`버킷 ${BUCKET}을 만들었습니다(공개, 이미지만).`);
  }

  const { data: existing } = bucket ? await storage.storage.from(BUCKET).list(PREFIX, { limit: 10000 }) : { data: [] };
  const uploaded = new Map((existing ?? []).map((f) => [f.name.replace(/\.[^.]+$/, ""), f.name]));
  const replaced = new Map<string, string>();
  let skipped = 0;

  for (const original of new Set(urls)) {
    const absolute = original.startsWith("//") ? `https:${original}` : original;
    const key = createHash("sha1").update(absolute).digest("hex").slice(0, 20);
    let name = uploaded.get(key);
    if (!name) {
      if (dryRun) {
        skipped++;
        continue;
      }
      const res = await fetch(absolute).catch(() => null);
      const type = res?.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
      if (!res?.ok || !type.startsWith("image/")) {
        skipped++;
        continue;
      }
      const image = await shrink(Buffer.from(await res.arrayBuffer()), type);
      name = `${key}.${EXT[image.type] ?? "img"}`;
      const { error } = await storage.storage
        .from(BUCKET)
        .upload(`${PREFIX}/${name}`, image.body, {
          contentType: image.type,
          upsert: true,
          cacheControl: "31536000",
        });
      if (error) throw error;
      uploaded.set(key, name);
      process.stdout.write(".");
    }
    const { data } = storage.storage.from(BUCKET).getPublicUrl(`${PREFIX}/${name}`);
    replaced.set(original, data.publicUrl);
  }
  return { replaced, skipped };
}

/** text 안의 원본 주소를 옮긴 주소로. 긴 주소부터 바꿔서 한 주소가 다른 주소의 앞부분일 때 잘못 바뀌지 않게 한다. */
export function replaceUrls(text: string, replaced: Map<string, string>) {
  let next = text;
  for (const [from, to] of [...replaced.entries()].sort((a, b) => b[0].length - a[0].length)) next = next.split(from).join(to);
  return next;
}
