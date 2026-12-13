import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/dh/lib/listup/gemini", () => ({ runStructuredOutput: vi.fn() }));
import type { Prisma } from "@/generated/prisma";
import { applyDealOutcome, judgeDealOutcome } from "./dealOutcome";
import { brandOf, bracketNames, peopleIn, senderName, titleFromGreeting } from "./replyToDeal";
import type { ParsedMail } from "./parse";

const mail = (text: string, subject = "[인포시즈] 겨울 프로젝트 참여 확정 건"): ParsedMail =>
  ({ id: "m1", threadId: "t1", from: "서윤영 <seoyy@infocz.co.kr>", to: "admin@ghsnu.com", subject, text, receivedAt: new Date("2026-12-10T14:42:00Z") }) as ParsedMail;

const answer = (value: object) => vi.fn().mockResolvedValue({ value, inputTokens: 0, outputTokens: 0 });

describe("brandOf", () => {
  it("takes the company label before the public suffix", () => {
    expect(brandOf("infocz.co.kr")).toBe("infocz");
    expect(brandOf("infocz.ai")).toBe("infocz");
    expect(brandOf("mail.infocz.ai")).toBe("infocz");
    expect(brandOf("www.interviewbox.co.kr")).toBe("interviewbox");
  });
  it("skips labels too short to tell companies apart", () => {
    expect(brandOf("abc.co.kr")).toBeNull();
    expect(brandOf("localhost")).toBeNull();
  });
});

describe("bracketNames", () => {
  it("takes company names in brackets, not our own", () => {
    expect(bracketNames("RE: [에이아이지먼트] Growth Hackers 산학협력 제안 회신")).toEqual(["에이아이지먼트"]);
    expect(bracketNames("[Growth Hackers X Infocz] 미팅 랩업 드립니다.")).toEqual([]);
    expect(bracketNames("미팅 일정 문의")).toEqual([]);
  });
});

describe("people in mail headers", () => {
  it("splits names, Outlook-style titles and addresses", () => {
    expect(peopleIn(`이용석 <island78@aigement.com>, "조신혁/CEO" <shcho@aigement.com>, 우애화/과장/개발본부 <aiheyu@aigement.com>`)).toEqual([
      { address: "island78@aigement.com", name: "이용석", title: null },
      { address: "shcho@aigement.com", name: "조신혁", title: "CEO" },
      { address: "aiheyu@aigement.com", name: "우애화", title: "과장" },
    ]);
    expect(peopleIn("")).toEqual([]);
    expect(senderName('"서 윤영" <seoyy@infocz.co.kr>')).toBe("서윤영");
    expect(senderName("Dia Seo <seoyy@infocz.co.kr>")).toBe("Dia Seo");
  });
  it("reads the title from our greeting", () => {
    expect(titleFromGreeting("안녕하세요, 이용석 본부장님.\nGrowth Hackers 여재욱입니다.", "이용석")).toBe("본부장");
    expect(titleFromGreeting("서윤영 CSO님 안녕하세요", "서윤영")).toBe("CSO");
    expect(titleFromGreeting("이용석님 안녕하세요", "이용석")).toBeNull();
  });
});

describe("judgeDealOutcome", () => {
  it("reads only the new reply, not the quoted thread", async () => {
    const run = answer({ outcome: "none", lostReason: "none", evidence: "" });
    await judgeDealOutcome(mail("일정 확인했습니다.\n\nOn Mon, 김주형 wrote:\n> 확정하시면 알려주세요"), "received", "인포시즈", run);
    const prompt = run.mock.calls[0]![0] as string;
    expect(prompt).toContain("일정 확인했습니다.");
    expect(prompt).not.toContain("확정하시면 알려주세요");
    expect(prompt).toContain("인포시즈이(가) 그로스해커스");
  });
  it("returns won with the quoted evidence", async () => {
    const run = answer({ outcome: "won", lostReason: "none", evidence: "참여하는 것으로 확정하려고 합니다." });
    expect(await judgeDealOutcome(mail("인포시즈는 이번 겨울학기 프로젝트에 참여하는 것으로 확정하려고 합니다."), "received", "인포시즈", run)).toEqual({
      outcome: "won",
      lostReason: null,
      evidence: "참여하는 것으로 확정하려고 합니다.",
    });
  });
  it("keeps a lost reason, falling back to other when the model returns none", async () => {
    expect((await judgeDealOutcome(mail("이번에는 어렵겠습니다"), "sent", "에이아이지먼트", answer({ outcome: "lost", lostReason: "their_side", evidence: "x" }))).lostReason).toBe("their_side");
    expect((await judgeDealOutcome(mail("이번에는 어렵겠습니다"), "sent", "에이아이지먼트", answer({ outcome: "lost", lostReason: "none", evidence: "x" }))).lostReason).toBe("other");
  });
  it("treats a failed call as none", async () => {
    const run = vi.fn().mockRejectedValue(new Error("limit"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await judgeDealOutcome(mail("확정합니다"), "received", "인포시즈", run)).outcome).toBe("none");
  });
});

function fakeTx(outreach?: { outcomeStatus: string | null; version: number }) {
  const tx = {
    engagement: { update: vi.fn() },
    engagementActivity: { create: vi.fn() },
    outreach: { findUnique: vi.fn().mockResolvedValue(outreach ?? null), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    outreachOutcomeEvent: { create: vi.fn() },
  };
  return { tx, client: tx as unknown as Prisma.TransactionClient };
}
const ctx = { actorId: "bot", at: new Date("2026-12-10T14:42:00Z"), direction: "received" as const, subject: "s" };
const open = { id: "e1", outreachId: null, stage: "discussing" as const, stageSetAt: new Date(0), outreach: null };

describe("applyDealOutcome", () => {
  it("moves an open deal to won and leaves the evidence as a note", async () => {
    const { tx, client } = fakeTx();
    expect(await applyDealOutcome(client, open, { outcome: "won", lostReason: null, evidence: "확정하려고 합니다" }, ctx)).toBe(true);
    expect(tx.engagement.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "e1" }, data: expect.objectContaining({ stage: "won" }) }));
    expect(tx.engagementActivity.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: "stage_change", fromStage: "discussing", toStage: "won" }) }));
    expect(tx.engagementActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "note", body: '받은 메일을 보고 자동으로 확정(으)로 옮김 — "확정하려고 합니다"' }) }),
    );
  });
  it("closes with the lost reason and marks a bot outreach rejected", async () => {
    const { tx, client } = fakeTx({ outcomeStatus: "in_discussion", version: 3 });
    await applyDealOutcome(client, { ...open, outreachId: "o1" }, { outcome: "lost", lostReason: "their_side", evidence: "어렵겠습니다" }, { ...ctx, direction: "sent" });
    expect(tx.engagement.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { lostReason: "their_side" } });
    expect(tx.outreach.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ outcomeStatus: "rejected" }) }));
    expect(tx.engagement.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ stage: "closed" }) }));
  });
  it("does nothing for none or for deals already decided", async () => {
    const { tx, client } = fakeTx();
    expect(await applyDealOutcome(client, open, { outcome: "none", lostReason: null, evidence: "" }, ctx)).toBe(false);
    expect(await applyDealOutcome(client, { ...open, stage: "won" }, { outcome: "lost", lostReason: "other", evidence: "x" }, ctx)).toBe(false);
    expect(tx.engagement.update).not.toHaveBeenCalled();
    expect(tx.engagementActivity.create).not.toHaveBeenCalled();
  });
});
