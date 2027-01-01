import sharp from "sharp";

// Notion 프로젝트 페이지 아이콘(정사각형 기업 로고)을 만든다. 고르는 순서:
//   ① 프로젝트 썸네일의 로고가 정사각형에 가까우면 그것 ② 사이트 아이콘(파비콘)
//   ③ 가로로 긴 글자 로고(작게 보이지만 로고다). 다 없으면 null — 기본 폴더 아이콘으로 둔다.
const SIZE = 256;
const MIN_FAVICON = 48; // 이보다 작으면 키웠을 때 뭉개진다
const PHOTO_ENTROPY = 5; // logoThumbnail.ts와 같은 기준: 이보다 복잡하면 로고가 아니라 사진
const SQUARISH = 1.3; // 이 안이면 썸네일 로고가 아이콘으로 바로 쓸 만하다
const WHITE = { r: 255, g: 255, b: 255 };

async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

export const hostOf = (domain: string) => domain.trim().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");

/** 사이트 아이콘 → 정사각형. 투명한 로고는 흰 바탕에 올린다(다크 모드에서 검은 로고가 사라지지 않게). */
export async function squareFavicon(source: Buffer): Promise<Buffer | null> {
  const { width = 0, height = 0 } = await sharp(source).metadata();
  if (Math.min(width, height) < MIN_FAVICON) return null;
  const { isOpaque } = await sharp(source).stats();
  const inner = isOpaque ? SIZE : Math.round(SIZE * 0.84);
  const logo = await sharp(source).resize(inner, inner, { fit: "contain", background: { ...WHITE, alpha: 0 } }).png().toBuffer();
  return sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: WHITE } })
    .composite([{ input: logo }])
    .png()
    .toBuffer();
}

/** 프로젝트 썸네일(16:9, 바탕 가운데 로고) → 바탕을 잘라내고 정사각형. 사진이거나 maxRatio보다 길쭉하면 null. */
export async function squareThumbnail(source: Buffer, maxRatio = Infinity): Promise<Buffer | null> {
  const px = await sharp(source).extract({ left: 0, top: 0, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  const background = { r: px[0]!, g: px[1]!, b: px[2]! };
  const trimmed = await sharp(source).trim({ background, threshold: 24 }).png().toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!trimmed) return null;
  const { width, height } = trimmed.info;
  if (Math.max(width / height, height / width) > maxRatio) return null;
  if ((await sharp(trimmed.data).stats()).entropy > PHOTO_ENTROPY) return null;
  const inner = Math.round(SIZE * 0.84);
  const logo = await sharp(trimmed.data).resize(inner, inner, { fit: "inside" }).png().toBuffer();
  return sharp({ create: { width: SIZE, height: SIZE, channels: 3, background } }).composite([{ input: logo }]).png().toBuffer();
}

export async function companyIconImage(company: { domain: string | null; thumbnailUrl: string | null }): Promise<Buffer | null> {
  const thumbnail = company.thumbnailUrl ? await download(company.thumbnailUrl) : null;
  const logo = thumbnail && (await squareThumbnail(thumbnail, SQUARISH).catch(() => null));
  if (logo) return logo;
  if (company.domain) {
    const favicon = await download(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostOf(company.domain))}&sz=128`);
    const icon = favicon && (await squareFavicon(favicon).catch(() => null));
    if (icon) return icon;
  }
  return thumbnail && (await squareThumbnail(thumbnail).catch(() => null));
}
