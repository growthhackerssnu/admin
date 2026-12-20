import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { assertEditable, canOpenToday, canRead, canSeeAuthor, decorationInput, isRevealed, isTreeCohort, letterInput, revealDay, TREE_REVEAL_AT } from "./trees";

const R = TREE_REVEAL_AT["19"];

const before = new Date("2027-01-16T08:59:59Z"); // 1/16 17:59:59 KST
const after = new Date("2027-01-16T09:00:00Z"); // 1/16 18:00 KST
const letter = { ownerPageId: "aaaa-bbbb", authorMemberId: "writer", openedAt: null };

describe("trees", () => {
  const owner = { memberId: "owner", pageId: "aaaabbbb", master: false };
  const other = { memberId: "other", pageId: "cccc", master: false };
  const master = { memberId: "m", pageId: null, master: true };
  const writer = { memberId: "writer", pageId: null, master: false };
  it("opens 19기 trees on 2027-01-16 18:00 KST and 20기 trees on 2027-01-08 18:00 KST", () => {
    expect(isRevealed(R, before)).toBe(false);
    expect(isRevealed(R, after)).toBe(true);
    const r20 = TREE_REVEAL_AT["20"];
    expect(isRevealed(r20, new Date("2027-01-08T08:59:59Z"))).toBe(false);
    expect(isRevealed(r20, new Date("2027-01-08T09:00:00Z"))).toBe(true);
    expect(revealDay(R)).toBe("1월 16일");
    expect(revealDay(r20)).toBe("1월 8일");
    expect(isTreeCohort("19")).toBe(true);
    expect(isTreeCohort(20)).toBe(true);
    expect(isTreeCohort("18")).toBe(false);
    expect(isTreeCohort(null)).toBe(false);
  });
  it("lets the owner read only opened letters before the reveal, and never others", () => {
    expect(canRead(letter, writer, R, before)).toBe(true);
    expect(canRead(letter, master, R, before)).toBe(true);
    expect(canRead(letter, owner, R, before)).toBe(false);
    expect(canRead({ ...letter, openedAt: before }, owner, R, before)).toBe(true);
    expect(canRead(letter, owner, R, after)).toBe(true);
    expect(canRead(letter, other, R, before)).toBe(false);
    expect(canRead(letter, other, R, after)).toBe(false);
  });
  it("shows the writer to the master always and to the owner only after the reveal", () => {
    expect(canSeeAuthor(letter, master, R, before)).toBe(true);
    expect(canSeeAuthor(letter, writer, R, before)).toBe(true);
    expect(canSeeAuthor({ ...letter, openedAt: before }, owner, R, before)).toBe(false);
    expect(canSeeAuthor(letter, owner, R, after)).toBe(true);
  });
  it("lets the owner open one letter a day (KST) until the reveal", () => {
    const day1 = new Date("2026-12-20T15:30:00Z"); // 12/21 00:30 KST
    const day1Late = new Date("2026-12-21T14:00:00Z"); // 12/21 23:00 KST
    const day2 = new Date("2026-12-21T15:00:00Z"); // 12/22 00:00 KST
    expect(canOpenToday([null, null], R, day1)).toBe(true);
    expect(canOpenToday([day1, null], R, day1Late)).toBe(false);
    expect(canOpenToday([day1, null], R, day2)).toBe(true);
    expect(canOpenToday([null], R, after)).toBe(false);
  });
  it("lets only the writer edit, and only before the reveal", () => {
    const writer = { memberId: "writer", pageId: null, master: false };
    expect(() => assertEditable(letter, writer, R, before)).not.toThrow();
    expect(() => assertEditable(letter, { ...writer, memberId: "other" }, R, before)).toThrow();
    expect(() => assertEditable(letter, writer, R, after)).toThrow();
    // 삭제는 공개 뒤에도 쓴 사람만
    expect(() => assertEditable(letter, writer, R, after, { anyTime: true })).not.toThrow();
    expect(() => assertEditable(letter, { ...writer, memberId: "other" }, R, after, { anyTime: true })).toThrow();
  });
  it("accepts only known papers, wraps and stickers", () => {
    expect(letterInput.safeParse({ wrap: "gift", paper: "knit", body: "안녕", x: 0.5, y: 0.5 }).success).toBe(true);
    expect(letterInput.safeParse({ wrap: "box", paper: "knit", body: "안녕", x: 0.5, y: 0.5 }).success).toBe(false);
    expect(letterInput.safeParse({ wrap: "gift", paper: "knit", body: "  ", x: 0.5, y: 0.5 }).success).toBe(false);
    expect(decorationInput.safeParse({ kind: "emoji", key: "jiyun-mazayong", x: 0, y: 1 }).success).toBe(true);
    expect(decorationInput.safeParse({ kind: "emoji", key: "catch-minjae", x: 0, y: 1 }).success).toBe(true);
    expect(decorationInput.safeParse({ kind: "emoji", key: "bauble", x: 0, y: 1 }).success).toBe(false);
    expect(decorationInput.safeParse({ kind: "classic", key: "bauble", x: 0, y: 1.2 }).success).toBe(false);
  });
});
