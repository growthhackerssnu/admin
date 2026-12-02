import { describe, expect, it } from "vitest";
import { awaitingFirstReply } from "./salesRows";

const cold = { source: "outbound_bot" as const, priority: null, activities: [], outreach: { outcomeStatus: "pending" } };

describe("수주 관리에서 빼는 '첫 메일만 보낸' 컨택", () => {
  it("hides a bot send with no reply, priority or record", () => {
    expect(awaitingFirstReply(cold, "contacted", false)).toBe(true);
  });
  it("keeps replied, prioritized, repeat, recorded or later-stage deals", () => {
    expect(awaitingFirstReply({ ...cold, outreach: { outcomeStatus: "in_discussion" } }, "contacted", false)).toBe(false);
    expect(awaitingFirstReply({ ...cold, priority: "3" }, "contacted", false)).toBe(false);
    expect(awaitingFirstReply(cold, "contacted", true)).toBe(false);
    expect(awaitingFirstReply({ ...cold, activities: [{ type: "email", occurredAt: new Date() }] }, "contacted", false)).toBe(false);
    expect(awaitingFirstReply(cold, "meeting", false)).toBe(false);
    expect(awaitingFirstReply({ ...cold, source: "inbound" as const }, "contacted", false)).toBe(false);
  });
});
