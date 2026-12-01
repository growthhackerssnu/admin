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
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { mirrorImages, replaceUrls, URL_PATTERN } from "./mirrorImages";

const SITE = path.join(__dirname, "../../../frontend/public/site");

async function main() {
  const files = [
    ...readdirSync(SITE).filter((f) => f.endsWith(".html")).map((f) => path.join(SITE, f)),
    ...readdirSync(path.join(SITE, "assets/css")).map((f) => path.join(SITE, "assets/css", f)),
  ];
  const texts = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
  const urls = new Set<string>();
  for (const text of texts.values()) for (const match of text.matchAll(URL_PATTERN)) urls.add(match[0]);

  const { replaced, skipped } = await mirrorImages(urls);
  for (const [file, text] of texts) {
    const next = replaceUrls(text, replaced);
    if (next !== text) writeFileSync(file, next);
  }
  console.log(`\n이미지 ${replaced.size}개 옮김(새로 올림 포함), 이미지 아님·실패 ${skipped}개는 그대로 둠`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
