import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { nextPersonIcon, roundPhoto } from "./personIcons";

const ours = (tag: string) => ({ type: "external", external: { url: `https://x.supabase.co/storage/v1/object/public/hr-profile-photos/person-icons/p-${tag}-a.png` } });

describe("nextPersonIcon", () => {
  it("비었거나 기본 아이콘이면 사진으로, 사진이 없으면 기본 아이콘", () => {
    expect(nextPersonIcon(null, null)).toBe("default");
    expect(nextPersonIcon(null, "a.jpg")).toBe("a.jpg");
    expect(nextPersonIcon({ type: "icon", icon: { name: "user" } }, "a.jpg")).toBe("a.jpg");
    expect(nextPersonIcon({ type: "icon", icon: { name: "user" } }, null)).toBeNull();
  });
  it("사람이 올린 그림·이모지는 그대로 둔다", () => {
    for (const icon of [{ type: "file" }, { type: "custom_emoji" }, { type: "emoji" }, { type: "external", external: { url: "https://a.com/me.png" } }, { type: "icon", icon: { name: "star" } }])
      expect(nextPersonIcon(icon, "a.jpg")).toBeNull();
  });
  it("여기서 만든 아이콘은 사진이 바뀌었을 때만 다시 만든다", () => {
    expect(nextPersonIcon(ours("000000000000"), "a.jpg")).toBe("a.jpg");
    expect(nextPersonIcon(ours("000000000000"), null)).toBeNull();
  });
});

it("모서리는 투명하고 가운데는 사진인 동그라미", async () => {
  const red = await sharp({ create: { width: 400, height: 600, channels: 3, background: "#ff0000" } }).jpeg().toBuffer();
  const { data, info } = await sharp(await roundPhoto(red)).raw().toBuffer({ resolveWithObject: true });
  const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
  expect([info.width, info.height, alpha(0, 0), alpha(140, 140)]).toEqual([280, 280, 0, 255]);
});
