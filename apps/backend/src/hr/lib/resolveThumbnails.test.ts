import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { resolveThumbnails } from "./whitepapers";

const project = (notionPageId: string, title: string) => ({ notionPageId, title });

describe("resolveThumbnails", () => {
  it("같은 기업은 모든 분기가 가장 최신 로고 하나를 쓴다", () => {
    const list = [project("v2", "볼라 (26.4Q)"), project("v1", "볼라 (26.1Q)")];
    const out = resolveThumbnails(list, { v2: { url: "new" } }, (id) => (id === "v1" ? { thumbnailUrl: "old" } : null));
    expect([...out.values()]).toEqual(["new", "new"]);
  });

  it("최신 것이 사진이면 옛 로고를 쓰고, 사진뿐이면 사진을 쓴다", () => {
    const list = [project("m2", "모드하우스 (26.4Q)"), project("m1", "모드하우스 (25.2Q)"), project("x", "새회사 (26.4Q)")];
    const out = resolveThumbnails(list, { m2: { url: "photo", photo: true }, x: { url: "only", photo: true } }, (id) => (id === "m1" ? { thumbnailUrl: "logo" } : null));
    expect(Object.fromEntries(out)).toEqual({ m2: "logo", m1: "logo", x: "only" });
  });
});
