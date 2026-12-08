import sharp from "sharp";

// 프로젝트 썸네일(16:9)을 같은 모양으로 맞춘다. 노션 첫 이미지를 칸에 통째로 맞추면(contain)
// 정사각형 로고(파란 네모 위 글자 등)는 칸을 꽉 채워 거대해 보이고, 흰 바탕에 작게 그려진 로고만 예쁘게 보였다.
//   1. 가장자리 색(바탕)과 같은 테두리를 잘라낸다.
//   2. 남은 것이 사진이면(색이 복잡함) 칸을 꽉 채워 자른다(cover).
//   3. 로고면 한 번 더 본다: 남은 것이 단색 네모 위 로고면(볼라·사운독처럼) 그 네모 색을 카드 바탕으로 쓰고 안의 로고만 남긴다.
//   4. 바탕색으로 채운 16:9 칸 가운데, 정해진 상자(가로 62%·세로 52%) 안에 로고를 둔다 → 어떤 로고든 같은 여백.
const BOX_W = 0.62;
const BOX_H = 0.52;
// 사진/로고 가르는 색 엔트로피(sharp stats). 로고·글자는 대개 3 아래, 사진은 6 넘는다.
const PHOTO_ENTROPY = 5;

type Rgb = { r: number; g: number; b: number };

const isLight = ({ r, g, b }: Rgb) => Math.min(r, g, b) >= 235;

async function cornerColor(image: Buffer): Promise<Rgb> {
  const px = await sharp(image).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  return { r: px[0]!, g: px[1]!, b: px[2]! };
}

/** 바탕(가장자리)색 테두리를 잘라낸다. 전부 한 색이면 null. */
async function trimBy(image: Buffer, background: Rgb, threshold = 24) {
  try {
    const out = await sharp(image).trim({ background, threshold }).png().toBuffer({ resolveWithObject: true });
    return { data: out.data, width: out.info.width, height: out.info.height };
  } catch {
    return null;
  }
}

export async function logoThumbnail(source: Buffer, width: number, height: number, quality = 82): Promise<Buffer> {
  // 방향(EXIF)을 바로잡고 투명 부분은 흰색으로.
  const base = await sharp(source).rotate().flatten({ background: "#ffffff" }).png().toBuffer({ resolveWithObject: true });
  let background = await cornerColor(base.data);
  const whole = { data: base.data, width: base.info.width, height: base.info.height };
  const trimmed = await trimBy(base.data, background);
  // 잘라낼 바탕이 거의 없으면 이미 칸을 채운 그림(배너·카드형 썸네일)이다 — 그대로 꽉 채운다.
  // 단, 흰 바탕에 여백 없이 딱 맞게 자른 로고(GH X GH)는 배너가 아니다 — 아래 로고 길로 보낸다.
  const tight = !trimmed || trimmed.width * trimmed.height > whole.width * whole.height * 0.9;
  if (tight && !(isLight(background) && (await sharp(base.data).stats()).entropy <= PHOTO_ENTROPY))
    return sharp(base.data).resize(width, height, { fit: "cover" }).jpeg({ quality }).toBuffer();
  let content = trimmed ?? whole;

  const { entropy } = await sharp(content.data).stats();
  if (entropy > PHOTO_ENTROPY) return sharp(content.data).resize(width, height, { fit: "cover" }).jpeg({ quality }).toBuffer();

  // 단색 네모 위 로고: 네모 색을 바탕으로 삼고 안쪽 로고만 남긴다(테두리가 넓게 잘려 나갈 때만, 여백 없는 로고는 빼고).
  const innerBackground = await cornerColor(content.data);
  const inner = await trimBy(content.data, innerBackground, 40);
  if (!tight && inner && inner.width * inner.height < content.width * content.height * 0.85) {
    // 칠할 색은 모서리 한 점보다 그 네모의 대표색이 이음새가 덜 보인다(JPEG 얼룩·잔무늬).
    const { dominant } = await sharp(content.data).stats();
    background = dominant;
    content = inner;
  }

  const logo = await sharp(content.data)
    .resize(Math.round(width * BOX_W), Math.round(height * BOX_H), { fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
  return sharp({ create: { width, height, channels: 3, background } })
    .composite([{ input: logo.data, left: Math.round((width - logo.info.width) / 2), top: Math.round((height - logo.info.height) / 2) }])
    .jpeg({ quality })
    .toBuffer();
}
