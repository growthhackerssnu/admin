import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { assertEditable, canRead, decorationInput, isRevealed, letterInput } from "./trees";

const before = new Date("2027-01-15T14:59:59Z"); // 1/15 23:59:59 KST
const after = new Date("2027-01-15T15:00:00Z"); // 1/16 00:00 KST
const letter = { ownerPageId: "aaaa-bbbb", authorMemberId: "writer" };

describe("trees", () => {
  it("opens on 2027-01-16 00:00 KST", () => {
    expect(isRevealed(before)).toBe(false);
    expect(isRevealed(after)).toBe(true);
  });
  it("lets only the owner, the writer and the master read before the reveal", () => {
    expect(canRead(letter, { memberId: "writer", pageId: null, master: false }, before)).toBe(true);
    expect(canRead(letter, { memberId: "owner", pageId: "aaaabbbb", master: false }, before)).toBe(true);
    expect(canRead(letter, { memberId: "other", pageId: "cccc", master: false }, before)).toBe(false);
    expect(canRead(letter, { memberId: "m", pageId: null, master: true }, before)).toBe(true);
    expect(canRead(letter, { memberId: "other", pageId: "cccc", master: false }, after)).toBe(true);
  });
  it("lets only the writer edit, and only before the reveal", () => {
    const writer = { memberId: "writer", pageId: null, master: false };
    expect(() => assertEditable(letter, writer, before)).not.toThrow();
    expect(() => assertEditable(letter, { ...writer, memberId: "other" }, before)).toThrow();
    expect(() => assertEditable(letter, writer, after)).toThrow();
    // 삭제는 공개 뒤에도 쓴 사람만
    expect(() => assertEditable(letter, writer, after, { anyTime: true })).not.toThrow();
    expect(() => assertEditable(letter, { ...writer, memberId: "other" }, after, { anyTime: true })).toThrow();
  });
  it("accepts only known papers, wraps and stickers", () => {
    expect(letterInput.safeParse({ wrap: "gift", paper: "knit", body: "안녕", x: 0.5, y: 0.5 }).success).toBe(true);
    expect(letterInput.safeParse({ wrap: "box", paper: "knit", body: "안녕", x: 0.5, y: 0.5 }).success).toBe(false);
    expect(letterInput.safeParse({ wrap: "gift", paper: "knit", body: "  ", x: 0.5, y: 0.5 }).success).toBe(false);
    expect(decorationInput.safeParse({ kind: "emoji", key: "jiyun-mazayong", x: 0, y: 1 }).success).toBe(true);
    expect(decorationInput.safeParse({ kind: "emoji", key: "bauble", x: 0, y: 1 }).success).toBe(false);
    expect(decorationInput.safeParse({ kind: "classic", key: "bauble", x: 0, y: 1.2 }).success).toBe(false);
  });
});
