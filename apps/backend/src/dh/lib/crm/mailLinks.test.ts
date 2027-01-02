import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { matchMailLinks } = await import("./mailLinks");

const at = new Date("2026-12-31T04:51:00Z");
const rows = [
  { threadId: "t-other", receivedAt: at, subject: "다른 메일" },
  { threadId: "t1", receivedAt: at, subject: "RE: 겨울 프로젝트" },
];
const link = (body: string, occurredAt = at, type = "email") =>
  matchMailLinks([{ id: "a", type, body, occurredAt }], rows, "mail@example.com").get("a");

describe("메일 활동 → Gmail 대화", () => {
  it("시각과 제목이 모두 맞는 메일로 잇는다", () => {
    expect(link("받은 메일: RE: 겨울 프로젝트 (담당자)")).toBe("https://mail.google.com/mail/?authuser=mail%40example.com#all/t1");
  });
  it("시각이 다르거나 손으로 쓴 기록·메일이 아닌 기록은 잇지 않는다", () => {
    expect(link("받은 메일: RE: 겨울 프로젝트", new Date("2026-12-30T04:51:00Z"))).toBeUndefined();
    expect(link("RE: 겨울 프로젝트 답장함")).toBeUndefined();
    expect(link("받은 메일: RE: 겨울 프로젝트", at, "note")).toBeUndefined();
  });
});
