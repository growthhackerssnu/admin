import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./peopleCache", () => ({ getPeopleList: vi.fn() }));

const { photoFinder } = await import("./memberPhotos");

describe("photoFinder", () => {
  const find = photoFinder([
    { notionPageId: "aaaa-bbbb", profileImageUrl: "https://x/a.png" },
    { notionPageId: "cccc", profileImageUrl: null },
  ]);

  it("노션 ID의 대시 유무와 상관없이 찾는다", () => {
    expect(find("aaaabbbb")).toBe("https://x/a.png");
    expect(find("aaaa-bbbb")).toBe("https://x/a.png");
  });

  it("사진이 없거나 명단에 없으면 null", () => {
    expect(find("cccc")).toBeNull();
    expect(find("zzzz")).toBeNull();
  });
});
