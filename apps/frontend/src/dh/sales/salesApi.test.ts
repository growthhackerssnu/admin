import { describe, expect, it } from "vitest";
import { cardChip, columnOf, dueLabel, isExternalLead, seasonOfQuarter, whenOf, type Deal } from "./salesApi";

const deal = (extra: Partial<Deal> = {}): Deal => ({
  id: "e1", company: { id: "c1", name: "타임퍼센트" }, source: "outbound_bot", stage: "contacted", column: "contacted", priority: "2",
  owner: { id: "m1", name: "최민재" }, researcher: null, counterpart: null, nextAction: "문자 보내기", nextActionDueDate: "2026-11-29",
  nextMeetingAt: null, lastMeetingAt: null, lastTouchAt: "2026-11-21T00:00:00Z", daysInStage: 9, daysSinceTouch: 9, latestStatus: null,
  lostReason: null, recontactOn: null, contractSignedAt: null, projectCreated: false, repeat: false, section: "today",
  primary: { kind: "sms", label: "문자 문구 복사" }, suggestion: { action: "전화하기", dueDate: "2026-12-04" }, ...extra,
});

describe("수주 관리 표시", () => {
  it("words due dates like the mockup", () => {
    expect(dueLabel("2026-11-30", "2026-11-30")).toBe("오늘");
    expect(dueLabel("2026-11-29", "2026-11-30")).toBe("어제까지");
    expect(dueLabel("2026-11-25", "2026-11-30")).toBe("5일 지남");
    expect(dueLabel("2026-12-04", "2026-11-30")).toBe("12/4 (금)까지");
  });
  it("colors overdue rows red and due-today rows amber", () => {
    expect(whenOf(deal(), "2026-11-30")).toEqual({ text: "어제까지 · 마지막 연락 9일 전", tone: "danger" });
    expect(whenOf(deal({ nextActionDueDate: "2026-11-30" }), "2026-11-30").tone).toBe("warning");
  });
  it("chips: 할 일 칩은 없고 미팅 예정만", () => {
    expect(cardChip(deal(), "2026-11-30")).toBeNull();
    expect(cardChip(deal({ column: "won" }), "2026-11-30")).toBeNull();
  });
  it("uses the same column rule as the server (Notion 성사 여부)", () => {
    expect(columnOf("discussing", true)).toBe("meeting");
    expect(columnOf("discussing", false)).toBe("after");
    expect(columnOf("discussing", false, false)).toBe("replied");
    expect(columnOf("contacted", true)).toBe("meeting");
    expect(columnOf("completed", false)).toBe("won");
    expect(columnOf("closed", true)).toBe("lost");
  });
  it("turns a target quarter into a season label", () => {
    expect(seasonOfQuarter("2027-Q1")).toBe("27-1Q");
    expect(seasonOfQuarter(null)).toBeUndefined();
  });
});

describe("isExternalLead (목표 바꾸기·프로젝트 만들기 버튼)", () => {
  it("관리자와 활동 중인 대외협력 팀장만", () => {
    expect(isExternalLead("admin", [])).toBe(true);
    expect(isExternalLead("acting", ["external_lead"])).toBe(true);
    expect(isExternalLead("acting", ["external_member"])).toBe(false);
    expect(isExternalLead("alumni", ["external_lead"])).toBe(false);
  });
});
