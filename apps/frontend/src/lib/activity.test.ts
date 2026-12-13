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
const { pageLabel, installActivityTracking, trackPageView, splitSessions } = await import("./activity");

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

describe("splitSessions", () => {
  it("splits newest-first events on gaps over 30 minutes", () => {
    const at = (m: number) => ({ at: new Date(Date.UTC(2026, 11, 12, 10, m)).toISOString() });
    const items = [at(100), at(80), at(51), at(20), at(19)];
    expect(splitSessions(items).map((s) => s.length)).toEqual([3, 2]);
    expect(splitSessions([])).toEqual([]);
  });
});
