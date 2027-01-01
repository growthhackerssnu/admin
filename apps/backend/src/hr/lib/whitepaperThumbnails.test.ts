import { afterEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { peopleCache: { findUnique } } }));
vi.mock("./profileImage", async (original) => ({ ...(await original<typeof import("./profileImage")>()), getStorageAdminClient: () => ({}) }));

import { scheduleThumbnailSync, withoutSource } from "./whitepaperThumbnails";

const ours = "https://x.supabase.co/storage/v1/object/public/hr-profile-photos/whitepapers/a-new.jpg";
const good = { url: ours, source: "logo:https://notion/logo.png", style: 2, lastEditedTime: "1" };

describe("withoutSource", () => {
  it("기업 로고가 여기서 넣은 그림으로 바뀌었으면 지금 썸네일을 둔다", () => {
    expect(withoutSource({ lastEditedTime: "2", logoUrl: ours }, good)).toMatchObject({ url: ours, source: null, style: 2, lastEditedTime: "2" });
  });
  it("사람이 로고를 지웠거나 옛 모양으로 만든 것이면 비운다", () => {
    expect(withoutSource({ lastEditedTime: "2", logoUrl: null }, good).url).toBeNull();
    expect(withoutSource({ lastEditedTime: "2", logoUrl: ours }, { ...good, style: undefined }).url).toBeNull();
  });
});

describe("scheduleThumbnailSync", () => {
  afterEach(() => vi.unstubAllEnvs());
  const page = { notionPageId: "a", lastEditedTime: "1", logoUrl: null };

  it("staging·preview 리비전은 썸네일을 고쳐 쓰지 않는다", () => {
    vi.stubEnv("PREVIEW_REVISION", "1");
    scheduleThumbnailSync([page]);
    expect(findUnique).not.toHaveBeenCalled();
  });
  it("운영은 돈다", () => {
    vi.stubEnv("PREVIEW_REVISION", "0");
    findUnique.mockResolvedValue({ data: { a: { ...page, source: null, url: null } } });
    scheduleThumbnailSync([page]);
    expect(findUnique).toHaveBeenCalled();
  });
});
