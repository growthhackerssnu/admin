import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { squareFavicon, squareThumbnail } from "./projectIconImage";
import { isReplaceableIcon } from "./projectIcons";

const box = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();
const card = async (w: number, h: number) =>
  sharp({ create: { width: 640, height: 360, channels: 3, background: "#ffffff" } }).composite([{ input: await box(w, h, "#ff0000") }]).png().toBuffer();

describe("기업 로고 아이콘", () => {
  it("썸네일의 로고를 잘라 정사각형으로 만들고, 길쭉하면 maxRatio로 거른다", async () => {
    expect(await sharp((await squareThumbnail(await card(180, 180), 1.3))!).metadata()).toMatchObject({ width: 256, height: 256 });
    expect(await squareThumbnail(await card(400, 80), 1.3)).toBeNull();
    expect(await squareThumbnail(await card(400, 80))).not.toBeNull();
  });

  it("너무 작은 파비콘은 쓰지 않는다", async () => {
    expect(await squareFavicon(await box(16, 16, "#000"))).toBeNull();
    expect(await squareFavicon(await box(128, 128, "#000"))).not.toBeNull();
  });

  it("폴더이거나 빈 아이콘만 바꾼다", () => {
    expect(isReplaceableIcon(null)).toBe(true);
    expect(isReplaceableIcon({ type: "emoji", emoji: "📂" })).toBe(true);
    expect(isReplaceableIcon({ type: "emoji", emoji: "🚀" })).toBe(false);
    expect(isReplaceableIcon({ type: "file" })).toBe(false);
  });
});
