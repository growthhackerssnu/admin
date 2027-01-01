import sharp from "sharp";

// Notion 프로젝트 페이지 아이콘(정사각형 기업 로고)을 만든다. 고르는 순서:
//   ① 프로젝트 썸네일의 로고가 정사각형에 가까우면 그것 ② 사이트 아이콘(파비콘)
//   ③ 가로로 긴 글자 로고(작게 보이지만 로고다). 다 없으면 null — 기본 폴더 아이콘으로 둔다.
const SIZE = 256;
const MIN_FAVICON = 48; // 이보다 작으면 키웠을 때 뭉개진다
const PHOTO_ENTROPY = 5; // logoThumbnail.ts와 같은 기준: 이보다 복잡하면 로고가 아니라 사진
const SQUARISH = 1.3; // 이 안이면 썸네일 로고가 아이콘으로 바로 쓸 만하다
const WHITE = { r: 255, g: 255, b: 255 };

export async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

export const hostOf = (domain: string) => domain.trim().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "");

type Rgb = [number, number, number];
const isLight = (c: Rgb) => Math.min(...c) >= 235;
const distance = (a: Rgb, b: Rgb) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

/**
 * 색 네모(모서리가 둥글어도) 위의 로고면 그 색으로 칸을 꽉 채운다 — 네모 밖으로 흰 띠가 보이지 않게.
 * 네모가 아니면(글자·원형·흰 바탕 로고) null. image는 바깥 여백을 잘라낸 그림.
 */
async function fillTile(image: Buffer): Promise<Buffer | null> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  if (Math.max(width / height, height / width) > 1.1) return null;
  const inset = Math.max(1, Math.round(Math.min(width, height) * 0.015)); // 가장자리의 번진 한두 줄
  const { data } = await sharp(image)
    .extract({ left: inset, top: inset, width: width - inset * 2, height: height - inset * 2 })
    .resize(SIZE, SIZE, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number): Rgb => [data[(y * SIZE + x) * 3]!, data[(y * SIZE + x) * 3 + 1]!, data[(y * SIZE + x) * 3 + 2]!];
  const [low, mid, high] = [Math.round(SIZE * 0.02), SIZE / 2, Math.round(SIZE * 0.98) - 1];
  // 네 변의 가운데와, 모서리에서 12% 들어온 점이 모두 색이면 네모다(원이면 그 점이 바깥이라 희다).
  const [near, far] = [Math.round(SIZE * 0.12), Math.round(SIZE * 0.88)];
  const edges = [at(mid, low), at(mid, high), at(low, mid), at(high, mid)];
  const corners = [at(near, near), at(far, near), at(near, far), at(far, far)];
  if ([...edges, ...corners].some(isLight)) return null;
  if (edges.some((c) => distance(c, edges[0]!) > 70)) return null;

  // 둥근 모서리 바깥의 흰색(번진 경계 포함)을 그 모서리의 색으로 메운다.
  const reach = Math.round(SIZE * 0.3);
  corners.forEach((fill, n) => {
    const right = n % 2 === 1;
    const bottom = n > 1;
    const seen = new Set<number>();
    const queue: [number, number][] = [[0, 0]];
    while (queue.length) {
      const [dx, dy] = queue.pop()!;
      if (dx < 0 || dy < 0 || dx >= reach || dy >= reach || seen.has(dy * SIZE + dx)) continue;
      seen.add(dy * SIZE + dx);
      const x = right ? SIZE - 1 - dx : dx;
      const y = bottom ? SIZE - 1 - dy : dy;
      const c = at(x, y);
      // 모서리 색에서 흰색 쪽으로 밝아진 점만.
      if (!c.every((v, i) => v >= fill[i]! - 8) || distance(c, fill) <= 12) continue;
      fill.forEach((v, i) => (data[(y * SIZE + x) * 3 + i] = v));
      queue.push([dx + 1, dy], [dx - 1, dy], [dx, dy + 1], [dx, dy - 1]);
    }
  });
  return sharp(data, { raw: { width: SIZE, height: SIZE, channels: 3 } }).png().toBuffer();
}

const trimTo = (image: Buffer, background: { r: number; g: number; b: number }) =>
  sharp(image).trim({ background, threshold: 24 }).png().toBuffer({ resolveWithObject: true }).catch(() => null);

/** 사이트 아이콘 → 정사각형. 투명한 로고는 흰 바탕에 올린다(다크 모드에서 검은 로고가 사라지지 않게). */
export async function squareFavicon(source: Buffer): Promise<Buffer | null> {
  const { width = 0, height = 0 } = await sharp(source).metadata();
  if (Math.min(width, height) < MIN_FAVICON) return null;
  const flat = await sharp(source).flatten({ background: WHITE }).png().toBuffer();
  const tile = await fillTile((await trimTo(flat, WHITE))?.data ?? flat);
  if (tile) return tile;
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
  const trimmed = await trimTo(source, background);
  if (!trimmed) return null;
  const { width, height } = trimmed.info;
  if (Math.max(width / height, height / width) > maxRatio) return null;
  // 둘레에 바탕이 남아 있으면 흰 카드에 올린 로고다(사진 썸네일은 칸을 꽉 채운다) — 색이 복잡해도 로고로 쓴다.
  const full = await sharp(source).metadata();
  const framed = width < full.width! * 0.9 && height < full.height! * 0.9;
  if (!framed && (await sharp(trimmed.data).stats()).entropy > PHOTO_ENTROPY) return null;
  const tile = await fillTile(trimmed.data);
  if (tile) return tile;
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
