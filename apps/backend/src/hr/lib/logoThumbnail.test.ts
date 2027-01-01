import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { makeThumbnail } from "./logoThumbnail";

// 흰 칸 가장자리 한 줄의 흰 픽셀 비율. 로고 길이면 여백이라 거의 1, 꽉 채우면(cover) 낮다.
async function whiteEdgeRatio(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  let white = 0;
  for (let x = 0; x < info.width; x++) {
    const i = (2 * info.width + x) * info.channels; // 위에서 셋째 줄
    if (data[i]! > 230 && data[i + 1]! > 230 && data[i + 2]! > 230) white++;
  }
  return white / info.width;
}

describe("makeThumbnail", () => {
  it("흰 바탕에 여백 없이 자른 로고도 같은 여백 안에 둔다", async () => {
    // 모서리만 흰색이고 글자가 위아래 끝까지 닿는 로고(여백 없음) — 예전엔 배너로 보고 꽉 채워 잘랐다.
    const stripes = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#fff"/>` +
        `<rect x="10" y="0" width="120" height="200" fill="#01397C"/><rect x="270" y="0" width="120" height="200" fill="#01397C"/></svg>`,
    );
    const src = await sharp(stripes).png().toBuffer();
    expect(await whiteEdgeRatio((await makeThumbnail(src, 640, 360)).image)).toBeGreaterThan(0.95);
  });

  it("색 바탕 로고도 그 색을 카드에 번지게 하지 않고 흰 카드 가운데 네모로 둔다", async () => {
    const src = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#7a2bff"/><circle cx="120" cy="120" r="60"/></svg>')).png().toBuffer();
    const { image, photo } = await makeThumbnail(src, 640, 360);
    expect(photo).toBe(false);
    expect(await whiteEdgeRatio(image)).toBe(1);
    const corner = await sharp(image).extract({ left: 240, top: 100, width: 1, height: 1 }).raw().toBuffer();
    expect(corner[2]).toBeGreaterThan(200);
    expect(corner[1]).toBeLessThan(80);
  });

  it("사진처럼 색이 복잡하고 꽉 찬 그림은 그대로 꽉 채운다", async () => {
    const noise = Buffer.alloc(200 * 120 * 3).map(() => Math.floor(Math.random() * 256));
    const src = await sharp(noise, { raw: { width: 200, height: 120, channels: 3 } }).png().toBuffer();
    expect(await whiteEdgeRatio((await makeThumbnail(src, 640, 360)).image)).toBeLessThan(0.5);
    // 로고라고 알려 주면 색이 복잡해도 자르지 않는다.
    expect(await whiteEdgeRatio((await makeThumbnail(src, 640, 360, undefined, true)).image)).toBe(1);
  });
});
