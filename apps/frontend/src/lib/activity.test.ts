import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      onAuthStateChange: () => undefined,
    },
  },
}));
vi.mock("./viewAs", () => ({ getViewAs: () => null }));
const { pageLabel, installActivityTracking, trackPageView } = await import("./activity");

describe("pageLabel", () => {
  it("matches the longest app path", () => {
    expect(pageLabel("/dh/projects/abc")).toBe(pageLabel("/dh/projects"));
    expect(pageLabel("/dh/projects")).not.toBeNull();
    expect(pageLabel("/nowhere")).toBeNull();
  });
});

describe("activity tracking", () => {
  it("sends the first page view right away, so a few-second visit is still recorded", async () => {
    const sent = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", sent);
    // 이 테스트는 node에서 돈다 — 화면 객체는 쓰는 만큼만 흉내 낸다.
    vi.stubGlobal("window", { fetch: sent, addEventListener: () => undefined });
    vi.stubGlobal("document", { addEventListener: () => undefined });
    installActivityTracking();
    trackPageView("/hr/people");
    await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    const body = JSON.parse((sent.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.events[0]).toMatchObject({ type: "page_view", path: "/hr/people" });
  });
});
