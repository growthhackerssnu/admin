import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
const { pageLabel } = await import("./activity");

describe("pageLabel", () => {
  it("matches the longest app path", () => {
    expect(pageLabel("/dh/projects/abc")).toBe(pageLabel("/dh/projects"));
    expect(pageLabel("/dh/projects")).not.toBeNull();
    expect(pageLabel("/nowhere")).toBeNull();
  });
});
