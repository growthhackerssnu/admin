import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { followWhitepaperThumbnails, type PublicProjectRecord } from "./publicProjects";

const ID = "3ed40bd1-0676-80aa-bbd0-fab4cdd6f956";
const base = "https://x.supabase.co/storage/v1/object/public/hr-profile-photos/whitepapers";
const record = (thumbnailUrl: string | null) => ({ notionPageId: ID, thumbnailUrl }) as PublicProjectRecord;
const follow = (url: string | null, now: { url: string | null; photo?: boolean }) =>
  followWhitepaperThumbnails([record(url)], { [ID]: now })[0]!.thumbnailUrl;

describe("공개 소개 썸네일", () => {
  const old = `${base}/${ID}-mx67zss3.jpg?v=1`;
  const fresh = `${base}/${ID}-myczdoeo.jpg?v=2`;
  it("백서에서 가져온 썸네일은 백서의 지금 썸네일을 따라간다", () => {
    expect(follow(old, { url: fresh, photo: false })).toBe(fresh);
  });
  it("지금 썸네일이 없거나 사진이면 저장된 것을 둔다", () => {
    expect(follow(old, { url: null })).toBe(old);
    expect(follow(old, { url: fresh, photo: true })).toBe(old);
  });
  it("홈페이지에서 옮긴 로고·직접 올린 이미지·빈 값은 그대로", () => {
    for (const url of [`${base.replace("whitepapers", "public-projects")}/${ID}/thumb.jpg?v=1`, "https://x/site-assets/site/uploads/202612/a.jpg", null])
      expect(follow(url, { url: fresh })).toBe(url);
  });
});
