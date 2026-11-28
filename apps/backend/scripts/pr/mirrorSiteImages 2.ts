// 홈페이지 복제본(apps/frontend/public/site)이 쓰는 원본 이미지를 Supabase Storage로 옮기고 주소를 바꾼다.
// ghsnu.com(크리에이터링크)을 해지해도 이미지가 깨지지 않게 하려는 것이다.
//
//   - 대상: lh3.googleusercontent.com · storage.googleapis.com · i.addblock.net · ghsnu.com 의 이미지
//     (HTML의 src·srcset·인라인 style·<style>, 그리고 assets/css의 url())
//   - 저장: 홈페이지 전용 공개 버킷 site-assets의 site/<원본 주소 해시>.<확장자>(없으면 만든다).
//     원본 파일을 손대지 않고 그대로 올린다. hr-profile-photos 버킷은 JPEG만 받아서 따로 둔다.
//     같은 주소는 같은 경로라 다시 돌려도 이미 올린 건 건너뛴다.
//   - 이미지가 아닌 응답(HTML 등)이나 받기 실패한 주소는 그대로 둔다.
//
// 순서: node apps/frontend/scripts/snapshot-ghsnu.mjs  →  npm run site:mirror-images -w apps/backend
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getStorageAdminClient } from "@/hr/lib/profileImage";

const BUCKET = "site-assets";

const SITE = path.join(__dirname, "../../../frontend/public/site");
const PREFIX = "site";
const URL_PATTERN =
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

async function main() {
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("NEXT_PUBLIC_SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY가 필요합니다(.env.local).");

  const { data: bucket } = await storage.storage.getBucket(BUCKET);
  if (!bucket) {
    const { error } = await storage.storage.createBucket(BUCKET, {
      public: true,
      allowedMimeTypes: Object.keys(EXT),
      fileSizeLimit: "20MB",
    });
    if (error) throw error;
    console.log(`버킷 ${BUCKET}을 만들었습니다(공개, 이미지만).`);
  }

  const files = [
    ...readdirSync(SITE).filter((f) => f.endsWith(".html")).map((f) => path.join(SITE, f)),
    ...readdirSync(path.join(SITE, "assets/css")).map((f) => path.join(SITE, "assets/css", f)),
  ];
  const texts = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
  const urls = new Set<string>();
  for (const text of texts.values()) for (const match of text.matchAll(URL_PATTERN)) urls.add(match[0]);

  const { data: existing } = await storage.storage.from(BUCKET).list(PREFIX, { limit: 10000 });
  const uploaded = new Map((existing ?? []).map((f) => [f.name.replace(/\.[^.]+$/, ""), f.name]));
  const replaced = new Map<string, string>();
  let skipped = 0;

  for (const original of urls) {
    const absolute = original.startsWith("//") ? `https:${original}` : original;
    const key = createHash("sha1").update(absolute).digest("hex").slice(0, 20);
    let name = uploaded.get(key);
    if (!name) {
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

  // 긴 주소부터 바꿔서 한 주소가 다른 주소의 앞부분일 때 잘못 바뀌지 않게 한다.
  const ordered = [...replaced.entries()].sort((a, b) => b[0].length - a[0].length);
  for (const [file, text] of texts) {
    let next = text;
    for (const [from, to] of ordered) next = next.split(from).join(to);
    if (next !== text) writeFileSync(file, next);
  }
  console.log(`\n이미지 ${replaced.size}개 옮김(새로 올림 포함), 이미지 아님·실패 ${skipped}개는 그대로 둠`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
