import { describe, expect, it, vi } from "vitest";

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});
const { backup } = await import("./backupStore");

describe("backupStore", () => {
  it("슬랙 로그인을 이 기기에 저장하고 연결 끊기로 지운다", () => {
    const session = { token: "xoxp-test", userId: "U1", teamId: "T1", teamName: "GH" };
    backup.setSession(session);
    expect(JSON.parse(localStorage.getItem("gh-slack-session")!)).toEqual(session);
    expect(backup.get().session).toEqual(session);
    backup.setSession(undefined);
    expect(localStorage.getItem("gh-slack-session")).toBeNull();
    expect(backup.get().session).toBeUndefined();
  });
});
