import { beforeEach, describe, expect, it } from "vitest";

// 테스트 환경(node)에는 localStorage가 없어 Map으로 흉내 낸다.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});
import { clearViewAs, getViewAs, getViewAsPrefs, setViewAsPrefs, syncViewAsOwner } from "./viewAs";

describe("view-as follows the account that turned it on", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("admin:view-as", "acting");
  });

  it("keeps it for the same account and clears it after switching", () => {
    expect(syncViewAsOwner("admin-a")).toBe(false);
    expect(syncViewAsOwner("admin-a")).toBe(false);
    expect(getViewAs()).toBe("acting");
    expect(syncViewAsOwner("admin-b")).toBe(true);
    expect(getViewAs()).toBeNull();
  });

  it("clears it on sign-out", () => {
    syncViewAsOwner("admin-a");
    expect(syncViewAsOwner(null)).toBe(true);
    expect(getViewAs()).toBeNull();
  });
});

describe("view-as member prefs cache", () => {
  beforeEach(() => localStorage.clear());

  it("only returns the cache for the member being viewed, and clears with the view", () => {
    localStorage.setItem("admin:view-as", "member:a");
    setViewAsPrefs({ theme: "dark" });
    expect(getViewAsPrefs()).toEqual({ theme: "dark" });
    localStorage.setItem("admin:view-as", "member:b");
    expect(getViewAsPrefs()).toBeNull();
    clearViewAs();
    expect(localStorage.getItem("admin:view-as-prefs")).toBeNull();
  });
});
