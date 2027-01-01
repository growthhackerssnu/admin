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

  it("색 네모는 둥근 모서리까지 그 색으로 꽉 채우고, 원형은 그대로 둔다", async () => {
    const svg = (shape: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128">${shape}<circle cx="64" cy="64" r="20" fill="#fff"/></svg>`)).png().toBuffer();
    const pixel = async (image: Buffer, x: number, y: number) => [...(await sharp(image).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    const tile = (await squareFavicon(await svg('<rect x="8" y="8" width="112" height="112" rx="26" fill="#3366ff"/>')))!;
    for (const [x, y] of [[0, 0], [255, 0], [0, 255], [255, 255], [10, 10], [128, 1]] as const) expect(await pixel(tile, x, y)).toEqual([51, 102, 255]);
    expect(await pixel(tile, 128, 128)).toEqual([255, 255, 255]);
    expect(await pixel((await squareFavicon(await svg('<circle cx="64" cy="64" r="60" fill="#000"/>')))!, 0, 0)).toEqual([255, 255, 255]);
  });

  it("너무 작은 파비콘은 쓰지 않는다", async () => {
    expect(await squareFavicon(await box(16, 16, "#000"))).toBeNull();
    expect(await squareFavicon(await box(128, 128, "#000"))).not.toBeNull();
  });

  it("폴더이거나 비었거나 여기서 만든 아이콘만 바꾼다", () => {
    expect(isReplaceableIcon(null)).toBe(true);
    expect(isReplaceableIcon({ type: "emoji", emoji: "📂" })).toBe(true);
    expect(isReplaceableIcon({ type: "emoji", emoji: "🚀" })).toBe(false);
    expect(isReplaceableIcon({ type: "file" })).toBe(false);
    expect(isReplaceableIcon({ type: "external", external: { url: "https://x.supabase.co/storage/v1/object/public/hr-profile-photos/project-icons/a.png" } })).toBe(true);
    expect(isReplaceableIcon({ type: "external", external: { url: "https://example.com/a.png" } })).toBe(false);
  });
});
