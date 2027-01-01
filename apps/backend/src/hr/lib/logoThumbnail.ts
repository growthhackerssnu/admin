import sharp from "sharp";

// 프로젝트 썸네일(16:9)을 같은 모양으로 맞춘다: 흰 카드 가운데, 정해진 상자 안에 로고.
//   1. 가장자리 색(바탕)과 같은 테두리를 잘라낸다.
//   2. 사진이면(색이 복잡함) 칸을 꽉 채워 자른다(cover).
//   3. 로고면 흰 카드 가운데 상자(가로 62%·세로 52%) 안에 둔다 → 어떤 로고든 같은 여백.
//      색 바탕 위 로고(볼라·사운독·포인트쓰리)는 그 색을 카드 전체로 번지게 하지 않고, 색 네모째로 흰 카드에 올린다.
const BOX_W = 0.62;
const BOX_H = 0.52;
// 사진/로고 가르는 색 엔트로피(sharp stats). 로고·글자는 대개 3 아래, 사진은 6 넘는다.
const PHOTO_ENTROPY = 5;
const WHITE = { r: 255, g: 255, b: 255 };

type Rgb = { r: number; g: number; b: number };

const isLight = ({ r, g, b }: Rgb) => Math.min(r, g, b) >= 235;

async function cornerColor(image: Buffer): Promise<Rgb> {
  const px = await sharp(image).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  return { r: px[0]!, g: px[1]!, b: px[2]! };
}

type Box = { left: number; top: number; width: number; height: number };

/** 바탕(가장자리)색 테두리를 뺀 안쪽 영역. 전부 한 색이면 null. */
async function contentBox(image: Buffer, background: Rgb, threshold = 24): Promise<Box | null> {
  try {
    const { info } = await sharp(image).trim({ background, threshold }).png().toBuffer({ resolveWithObject: true });
    return { left: -(info.trimOffsetLeft ?? 0), top: -(info.trimOffsetTop ?? 0), width: info.width, height: info.height };
  } catch {
    return null;
  }
}

/** 썸네일과, 그것이 로고가 아니라 사진인지. 로고인 것을 아는 그림(사이트 아이콘)은 isLogo — 색이 복잡해도 자르지 않는다. */
export async function makeThumbnail(source: Buffer, width: number, height: number, quality = 82, isLogo = false): Promise<{ image: Buffer; photo: boolean }> {
  // 방향(EXIF)을 바로잡고 투명 부분은 흰색으로.
  const base = await sharp(source).rotate().flatten({ background: WHITE }).png().toBuffer();
  const background = await cornerColor(base);
  let content = base;
  // 흰 테두리는 걷어낸다. 색 바탕은 로고의 일부라 네모째로 둔다.
  if (isLight(background)) {
    const box = await contentBox(base, background);
    if (box) content = await sharp(base).extract(box).png().toBuffer();
  }
  if (!isLogo && (await sharp(content).stats()).entropy > PHOTO_ENTROPY)
    return { image: await sharp(content).resize(width, height, { fit: "cover" }).jpeg({ quality }).toBuffer(), photo: true };

  const logo = await sharp(content)
    .resize(Math.round(width * BOX_W), Math.round(height * BOX_H), { fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
  const image = await sharp({ create: { width, height, channels: 3, background: WHITE } })
    .composite([{ input: logo.data, left: Math.round((width - logo.info.width) / 2), top: Math.round((height - logo.info.height) / 2) }])
    .jpeg({ quality })
    .toBuffer();
  return { image, photo: false };
}
