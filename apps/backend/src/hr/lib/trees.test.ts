import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { assertEditable, canOpenToday, canRead, canSeeAuthor, decorationInput, isRevealed, letterInput } from "./trees";

const before = new Date("2027-01-16T08:59:59Z"); // 1/16 17:59:59 KST
const after = new Date("2027-01-16T09:00:00Z"); // 1/16 18:00 KST
const letter = { ownerPageId: "aaaa-bbbb", authorMemberId: "writer", openedAt: null };

describe("trees", () => {
  const owner = { memberId: "owner", pageId: "aaaabbbb", master: false };
  const other = { memberId: "other", pageId: "cccc", master: false };
  const master = { memberId: "m", pageId: null, master: true };
  const writer = { memberId: "writer", pageId: null, master: false };
  it("opens on 2027-01-16 18:00 KST", () => {
    expect(isRevealed(before)).toBe(false);
    expect(isRevealed(after)).toBe(true);
  });
  it("lets the owner read only opened letters before the reveal, and never others", () => {
    expect(canRead(letter, writer, before)).toBe(true);
    expect(canRead(letter, master, before)).toBe(true);
    expect(canRead(letter, owner, before)).toBe(false);
    expect(canRead({ ...letter, openedAt: before }, owner, before)).toBe(true);
    expect(canRead(letter, owner, after)).toBe(true);
    expect(canRead(letter, other, before)).toBe(false);
    expect(canRead(letter, other, after)).toBe(false);
  });
  it("shows the writer to the master always and to the owner only after the reveal", () => {
    expect(canSeeAuthor(letter, master, before)).toBe(true);
    expect(canSeeAuthor(letter, writer, before)).toBe(true);
    expect(canSeeAuthor({ ...letter, openedAt: before }, owner, before)).toBe(false);
    expect(canSeeAuthor(letter, owner, after)).toBe(true);
  });
  it("lets the owner open one letter a day (KST) until the reveal", () => {
    const day1 = new Date("2026-12-20T15:30:00Z"); // 12/21 00:30 KST
    const day1Late = new Date("2026-12-21T14:00:00Z"); // 12/21 23:00 KST
    const day2 = new Date("2026-12-21T15:00:00Z"); // 12/22 00:00 KST
    expect(canOpenToday([null, null], day1)).toBe(true);
    expect(canOpenToday([day1, null], day1Late)).toBe(false);
    expect(canOpenToday([day1, null], day2)).toBe(true);
    expect(canOpenToday([null], after)).toBe(false);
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
