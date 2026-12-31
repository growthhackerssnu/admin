import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { companyLogoUrl } from "@/hr/lib/companyLogos";
import { getStorageAdminClient, uploadResizedImage } from "@/hr/lib/profileImage";
import { companyName } from "@/hr/lib/projectTextMatch";
import { loadPublicProjects } from "@/hr/lib/publicProjects";
import { getWhitepaperList } from "@/hr/lib/whitepapers";
import { getThumbnailUrls } from "@/hr/lib/whitepaperThumbnails";

// /pr 공개 소개 편집기에서 직접 올리는 이미지(썸네일·본문 이미지)와 "기존 썸네일 쓰기" 후보.
// 올린 이미지는 홈페이지 전용 공개 버킷 site-assets에 둔다(scripts/pr/mirrorSiteImages.ts와 같은 버킷).

export const SITE_IMAGE_BUCKET = "site-assets";
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
// SVG는 받지 않는다(스크립트를 품을 수 있다). 래스터만.
const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const ALLOWED_FORMATS = ["png", "jpeg", "webp", "gif"];

/** 올린 파일의 형식·크기 확인. 문제가 없으면 null. */
export function uploadProblem(file: { type: string; size: number }): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return "PNG·JPG·WEBP·GIF 이미지만 올릴 수 있습니다.";
  if (file.size === 0) return "빈 파일입니다.";
  if (file.size > MAX_UPLOAD_BYTES) return "이미지는 10MB까지 올릴 수 있습니다.";
  return null;
}

/** 리사이즈(긴 변 기준, 키우지 않음)해서 JPEG로 저장하고 공개 URL을 준다. */
export async function uploadSiteImage(source: Buffer, kind: "thumbnail" | "body"): Promise<string> {
  await assertImage(source);
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("파일 저장소가 설정되지 않았습니다.");
  const month = new Date().toISOString().slice(0, 7).replace("-", "");
  // 썸네일은 16:9 칸에 같은 여백으로(로고) 또는 꽉 채워(사진) 맞춘다 — logoThumbnail.ts. 본문 이미지는 비율 그대로.
  const { publicUrl } = await uploadResizedImage(storage, {
    bucket: SITE_IMAGE_BUCKET,
    path: `site/uploads/${month}/${randomUUID()}.jpg`,
    source,
    ...imageFit(kind),
  });
  return publicUrl;
}

export class UploadError extends Error {}

/** 브라우저가 알려 준 형식은 바꿔 보낼 수 있으니 실제 내용으로 한 번 더 본다. */
export async function assertImage(source: Buffer): Promise<void> {
  const format = await sharp(source).metadata().then((m) => m.format, () => undefined);
  if (!format || !ALLOWED_FORMATS.includes(format)) throw new UploadError("이미지 파일을 읽을 수 없습니다.");
}

/** 썸네일·본문 이미지 크기 규칙(공개 업로드와 임시 업로드가 같이 쓴다) */
export const imageFit = (kind: "thumbnail" | "body") =>
  kind === "thumbnail" ? { width: 640, height: 360, fit: "logo" as const } : { width: 1600, height: 1600, fit: "inside" as const };

export type ThumbnailCandidate = {
  url: string;
  label: string;
  // 연결된 백서면 그 ID. 화면이 "연결한 백서의 썸네일"을 고를 때 쓴다.
  notionPageId: string | null;
  // 같은 기업인지 맞춰 볼 이름들(기업명 한글·영문, 백서 제목의 기업명).
  names: string[];
};

/** 이미 있는 썸네일 전부(캐시만 읽는다 — Notion을 새로 부르지 않는다). 기업별로 고르는 건 화면이 한다. */
export async function thumbnailCandidates(): Promise<ThumbnailCandidate[]> {
  const [list, thumbnails, publics] = await Promise.all([
    getWhitepaperList().catch(() => []),
    getThumbnailUrls().catch(() => ({}) as Record<string, string>),
    loadPublicProjects(),
  ]);
  const out: ThumbnailCandidate[] = [];
  for (const p of publics) {
    if (!p.thumbnailUrl) continue;
    const label = p.label.split("|").pop()!.trim();
    out.push({
      url: p.thumbnailUrl,
      label: p.label || p.nameKo || "공개 소개",
      notionPageId: p.notionPageId,
      names: [p.nameKo, p.nameEn, label].filter((n): n is string => !!n),
    });
  }
  for (const w of list) {
    const company = companyName(w.title);
    const own = (thumbnails as Record<string, string>)[w.notionPageId];
    if (own) out.push({ url: own, label: `${w.quarter ?? ""} ${w.title} 백서`.trim(), notionPageId: w.notionPageId, names: [company] });
    const logo = companyLogoUrl(company);
    if (logo) out.push({ url: logo, label: `${company} 로고`, notionPageId: w.notionPageId, names: [company] });
  }
  return out;
}
