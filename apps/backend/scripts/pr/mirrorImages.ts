// 크리에이터링크(옛 ghsnu.com)·구글이 들고 있는 원본 이미지를 홈페이지 전용 공개 버킷 site-assets로 옮긴다.
// mirrorSiteImages.ts(복제 페이지 HTML)와 importBoards.ts(공지·FAQ 본문)가 같이 쓴다.
//   - 저장: site-assets/site/<원본 주소 해시>.<확장자>(버킷이 없으면 만든다). 원본 파일을 그대로 올린다.
//   - 같은 주소는 같은 경로라 다시 돌려도 이미 올린 건 건너뛴다.
//   - 이미지가 아닌 응답이나 받기 실패한 주소는 결과에서 빠진다(호출하는 쪽이 원래 주소를 그대로 둔다).
import { createHash } from "node:crypto";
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
      name = `${key}.${EXT[type] ?? "img"}`;
      const { error } = await storage.storage
        .from(BUCKET)
        .upload(`${PREFIX}/${name}`, Buffer.from(await res.arrayBuffer()), {
          contentType: type,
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
