import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicProjectRecord } from "@/hr/lib/publicProjects";

// 저장소는 가짜로: 임시 버킷의 파일과 공개 버킷에 올라간 경로를 기억한다.
const staged = new Map<string, { created_at: string }>();
const uploaded: string[] = [];
const removed: string[] = [];
const fakeStorage = {
  storage: {
    from: (bucket: string) => ({
      download: async (path: string) => (staged.has(path) ? { data: new Blob([new Uint8Array([1])]), error: null } : { data: null, error: new Error("없음") }),
      upload: async (path: string) => (uploaded.push(`${bucket}/${path}`), { error: null }),
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
      createSignedUrls: async (paths: string[]) => ({
        data: paths.filter((p) => staged.has(p)).map((p) => ({ path: p, signedUrl: `https://x.supabase.co/storage/v1/object/sign/${bucket}/${p}?token=t` })),
      }),
      list: async (folder: string) => ({
        data: [...staged].filter(([p]) => p.startsWith(`${folder}/`)).map(([p, f]) => ({ name: p.slice(folder.length + 1), ...f })),
      }),
      remove: async (paths: string[]) => (removed.push(...paths), { error: null }),
    }),
  },
};
vi.mock("@/hr/lib/profileImage", () => ({ getStorageAdminClient: () => fakeStorage, uploadResizedImage: vi.fn() }));

const { publishIntroImages, refFromSignedUrl, signIntroImages, stagedRefs, sweepIntroImages, unsignIntroImages } = await import("./introImages");

const record = (urls: { thumb?: string; images?: string[] }): PublicProjectRecord => ({
  notionPageId: "abc-123",
  sourceUrl: "",
  label: "26-2Q | 테스트",
  nameKo: null,
  nameEn: null,
  headline: ["제목"],
  thumbnailUrl: urls.thumb ?? null,
  blocks: [{ type: "text", text: "본문" }, ...(urls.images ?? []).map((url) => ({ type: "image" as const, url }))],
});

beforeEach(() => {
  staged.clear();
  uploaded.length = 0;
  removed.length = 0;
});

describe("임시 이미지 참조", () => {
  it("서명 주소 ↔ 참조", async () => {
    expect(refFromSignedUrl("https://x.supabase.co/storage/v1/object/sign/site-intro-staging/abc123/a.jpg?token=t")).toBe("staging://abc123/a.jpg");
    expect(refFromSignedUrl("https://x.supabase.co/storage/v1/object/public/site-assets/a.jpg")).toBeNull();
    expect(refFromSignedUrl("staging://abc123/a.jpg")).toBeNull();
    staged.set("abc123/a.jpg", { created_at: new Date().toISOString() });
    const signed = await signIntroImages(record({ thumb: "staging://abc123/a.jpg", images: ["https://elsewhere/b.png"] }));
    expect(signed.thumbnailUrl).toBe("https://x.supabase.co/storage/v1/object/sign/site-intro-staging/abc123/a.jpg?token=t");
    const back = await unsignIntroImages(signed, "abc-123");
    expect(back.thumbnailUrl).toBe("staging://abc123/a.jpg");
    expect(stagedRefs(back)).toEqual(["staging://abc123/a.jpg"]);
  });

  it("주소 끝 크기 표시(#w=50)는 오가는 동안 그대로 지킨다", async () => {
    staged.set("abc123/a.jpg", { created_at: new Date().toISOString() });
    const signed = await signIntroImages(record({ images: ["staging://abc123/a.jpg#w=50"] }));
    expect(signed.blocks[1]).toEqual({ type: "image", url: "https://x.supabase.co/storage/v1/object/sign/site-intro-staging/abc123/a.jpg?token=t#w=50" });
    const back = await unsignIntroImages(signed, "abc-123");
    expect(back.blocks[1]).toEqual({ type: "image", url: "staging://abc123/a.jpg#w=50" });
    const published = await publishIntroImages(back);
    expect((published.blocks[1] as { url: string }).url).toMatch(/\/site-assets\/site\/uploads\/.+\.jpg#w=50$/);
    const old = new Date(Date.now() - 2 * 86_400_000).toISOString();
    staged.set("abc123/a.jpg", { created_at: old });
    await sweepIntroImages("abc-123", new Set(["staging://abc123/a.jpg#w=50"]));
    expect(removed).toEqual([]);
  });

  it("다른 프로젝트의 임시 이미지는 받지 않는다", async () => {
    await expect(unsignIntroImages(record({ images: ["staging://other/a.jpg"] }), "abc-123")).rejects.toThrow(/이 프로젝트/);
    await expect(unsignIntroImages(record({ images: ["staging://abc123/../other/a.jpg"] }), "abc-123")).rejects.toThrow(/이 프로젝트/);
  });
});

describe("승인할 때", () => {
  it("임시 이미지를 공개 버킷으로 복사해 공개 주소로 바꾼다(같은 이미지는 한 번만)", async () => {
    staged.set("abc123/a.jpg", { created_at: new Date().toISOString() });
    const out = await publishIntroImages(record({ thumb: "staging://abc123/a.jpg", images: ["staging://abc123/a.jpg", "https://keep/c.png"] }));
    expect(uploaded).toHaveLength(1);
    expect(out.thumbnailUrl).toMatch(/^https:\/\/x\.supabase\.co\/storage\/v1\/object\/public\/site-assets\/site\/uploads\//);
    expect(out.blocks[1]).toEqual({ type: "image", url: out.thumbnailUrl });
    expect(out.blocks[2]).toEqual({ type: "image", url: "https://keep/c.png" });
    expect(stagedRefs(out)).toEqual([]);
  });

  it("임시 파일이 없으면 공개하지 않는다", async () => {
    await expect(publishIntroImages(record({ images: ["staging://abc123/gone.jpg"] }))).rejects.toThrow(/찾지 못했습니다/);
  });

  it("어디서도 안 쓰는 하루 지난 임시 파일만 지운다", async () => {
    const old = new Date(Date.now() - 2 * 86_400_000).toISOString();
    staged.set("abc123/used.jpg", { created_at: old });
    staged.set("abc123/orphan.jpg", { created_at: old });
    staged.set("abc123/fresh.jpg", { created_at: new Date().toISOString() });
    await sweepIntroImages("abc-123", new Set(["staging://abc123/used.jpg"]));
    expect(removed).toEqual(["abc123/orphan.jpg"]);
  });
});
