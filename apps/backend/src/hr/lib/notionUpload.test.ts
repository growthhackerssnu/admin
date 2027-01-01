import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { prepareImage } from "./notionUpload";

const image = (channels: 3 | 4) => sharp({ create: { width: 2000, height: 1000, channels, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } });

describe("prepareImage", () => {
  it("줄이고, 투명한 로고는 PNG로 남긴다", async () => {
    const logo = await prepareImage(await image(4).png().toBuffer());
    expect(logo.type).toBe("image/png");
    expect(await sharp(logo.data).metadata()).toMatchObject({ width: 1600, height: 800, hasAlpha: true });
    expect((await prepareImage(await image(3).jpeg().toBuffer())).type).toBe("image/jpeg");
  });
});
