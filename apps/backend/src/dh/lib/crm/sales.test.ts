import { describe, expect, it } from "vitest";
import type { PipelineStage } from "@/generated/prisma";
import { planNamedMerge } from "./merge";
import { matchCompany, nameCandidates, salesColumn, salesColumnStage, salesColumnStatus, salesColumns, stageToStatus, statusToStage } from "./notionPipelineMap";
import {
  completedActivityType,
  currentSeason,
  defaultSalesSettings as settings,
  kickoffOf,
  lostStatusText,
  primaryAction,
  queueSection,
  salesSettingsOf,
  seasonChoices,
  seasonTarget,
  suggestNext,
  weekRange,
  weeksUntil,
  wonCompanies,
  type DealFacts,
} from "./sales";

const now = new Date("2026-11-30T03:00:00Z"); // 한국 시간 11/30(월) 12:00
const today = "2026-11-30";
const h = (hours: number) => new Date(+now + hours * 3600_000);
const deal = (extra: Partial<DealFacts> = {}): DealFacts => ({
  id: "e1", stage: "contacted", column: "contacted", nextAction: null, nextActionDueDate: null, researcherId: null,
  contractSigned: false, meetings: [], activities: [], stageSince: h(-24 * 3), lastTouchAt: h(-24 * 3), ...extra,
});

describe("seasons and goals", () => {
  it("defaults kickoffs per quarter and lets settings override a season", () => {
    expect(kickoffOf("27-1Q", settings)).toBe("2027-01-05");
    expect(kickoffOf("27-3Q", settings)).toBe("2027-06-29");
    expect(kickoffOf("26-4Q", settings)).toBe("2026-09-28");
    expect(kickoffOf("27-1Q", { kickoffs: { "27-1Q": "2027-01-12" } })).toBe("2027-01-12");
  });
  it("picks the season whose kickoff has not passed yet", () => {
    expect(currentSeason("2026-11-30", settings)).toBe("27-1Q");
    expect(currentSeason("2027-01-05", settings)).toBe("27-1Q");
    expect(currentSeason("2027-01-06", settings)).toBe("27-2Q");
    expect(currentSeason("2026-09-28", { kickoffs: { "26-4Q": "2026-10-02" } })).toBe("26-4Q");
  });
  it("uses the regular target for 2Q·4Q and the vacation target for 1Q·3Q", () => {
    expect(seasonTarget("27-2Q", settings)).toBe(5);
    expect(seasonTarget("26-4Q", settings)).toBe(5);
    expect(seasonTarget("27-1Q", settings)).toBe(3);
    expect(seasonTarget("27-3Q", { ...settings, vacationTarget: 4 })).toBe(4);
  });
  it("counts weeks to kickoff, rounding up, never below zero", () => {
    expect(weeksUntil(today, "2027-01-05")).toBe(6);
    expect(weeksUntil(today, "2026-12-01")).toBe(1);
    expect(weeksUntil(today, "2026-09-28")).toBe(0);
  });
  it("lists every season with data plus the current and next, newest first", () => {
    expect(seasonChoices(["26-3Q", "26-4Q", "27-1Q", "25-4Q", "19-2Q", "bad"], "27-1Q")).toEqual(["27-2Q", "27-1Q", "26-4Q", "26-3Q", "25-4Q", "19-2Q"]);
  });
  it("counts won companies once across engagements and season projects (side projects too)", () => {
    const won = wonCompanies(
      [{ companyId: "pwc", stage: "won" }, { companyId: "a", stage: "completed" }, { companyId: "b", stage: "discussing" }],
      [{ companyId: "pwc" }, { companyId: "side" }],
    );
    expect([...won].sort()).toEqual(["a", "pwc", "side"]);
  });
  it("keeps only well-formed kickoff overrides from the settings row", () => {
    expect(salesSettingsOf({ followUpDays: 5, regularTarget: 6, vacationTarget: 2, kickoffs: { "27-1Q": "2027-01-09", bad: "x", "27-2Q": 3 } }))
      .toEqual({ followUpDays: 5, regularTarget: 6, vacationTarget: 2, kickoffs: { "27-1Q": "2027-01-09" } });
    expect(salesSettingsOf(null)).toEqual(settings);
  });
  it("starts the week on Monday in Korean time", () => {
    const { from, to } = weekRange(new Date("2026-12-06T14:59:00Z")); // 일요일 23:59 KST
    expect(from.toISOString()).toBe("2026-11-29T15:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-06T15:00:00.000Z");
  });
});

describe("queue rules", () => {
  it("puts due-today and overdue next actions first, but not for finished or lost deals", () => {
    expect(queueSection(deal({ nextAction: "문자", nextActionDueDate: "2026-11-29" }), now, today, settings)).toBe("today");
    expect(queueSection(deal({ nextAction: "메일", nextActionDueDate: today }), now, today, settings)).toBe("today");
    expect(queueSection(deal({ nextAction: "메일", nextActionDueDate: "2026-12-01" }), now, today, settings)).toBeNull();
    expect(queueSection(deal({ stage: "closed", column: "lost", nextAction: "재연락", nextActionDueDate: "2026-11-01" }), now, today, settings)).toBeNull();
  });
  it("flags meetings within 48 hours for prep", () => {
    expect(queueSection(deal({ stage: "discussing", column: "meeting", meetings: [h(47)] }), now, today, settings)).toBe("prep");
    expect(queueSection(deal({ stage: "discussing", column: "meeting", meetings: [h(49)], nextAction: "덱", nextActionDueDate: "2026-12-02" }), now, today, settings)).toBeNull();
  });
  it("asks for a follow-up within 7 days of a meeting with nothing recorded after it", () => {
    const met = deal({ stage: "discussing", column: "after", meetings: [h(-72)], nextAction: "x", nextActionDueDate: "2026-12-10" });
    expect(queueSection(met, now, today, settings)).toBe("after");
    expect(queueSection({ ...met, activities: [{ type: "email", occurredAt: h(-24) }] }, now, today, settings)).toBeNull();
    expect(queueSection({ ...met, meetings: [h(-24 * 8)] }, now, today, settings)).toBeNull();
    expect(queueSection({ ...met, stage: "won", column: "won" }, now, today, settings)).toBeNull();
  });
  it("calls a waiting deal stale after twice the follow-up interval without a next action", () => {
    expect(queueSection(deal({ lastTouchAt: h(-24 * 9) }), now, today, settings)).toBe("stale");
    expect(queueSection(deal({ lastTouchAt: h(-24 * 7) }), now, today, settings)).toBeNull();
    expect(queueSection(deal({ lastTouchAt: h(-24 * 9) }), now, today, { followUpDays: 5 })).toBeNull();
    expect(queueSection(deal({ lastTouchAt: h(-24 * 9), nextAction: "메일", nextActionDueDate: "2026-12-03" }), now, today, settings)).toBeNull();
  });
  it("picks a contextual primary action", () => {
    expect(primaryAction("today", { nextAction: "문자 보내기", researcherId: null }).kind).toBe("sms");
    expect(primaryAction("today", { nextAction: "전화하기", researcherId: null }).kind).toBe("call");
    expect(primaryAction("today", { nextAction: "2차 팔로업 메일", researcherId: null }).kind).toBe("mail");
    expect(primaryAction("prep", { nextAction: null, researcherId: null })).toEqual({ kind: "assign", label: "사전조사 배정" });
    expect(primaryAction("prep", { nextAction: null, researcherId: "m1" }).kind).toBe("deck");
    expect(primaryAction("after", { nextAction: null, researcherId: null }).label).toBe("후속 메일 쓰기");
    expect(primaryAction("stale", { nextAction: null, researcherId: null }).label).toBe("다음 할 일 정하기");
  });
  it("suggests the next step by stage, walking the follow-up ladder", () => {
    expect(suggestNext(deal(), now, today, settings)).toEqual({ action: "1차 팔로업 메일 보내기", dueDate: "2026-12-04" });
    const mailed = deal({ activities: [{ type: "email", occurredAt: h(-24) }, { type: "email", occurredAt: h(-12) }] });
    expect(suggestNext(mailed, now, today, settings).action).toBe("문자 보내기 (메일 2회 답 없음)");
    expect(suggestNext(mailed, now, today, settings, { done: 1 }).action).toBe("전화하기");
    expect(suggestNext(deal({ column: "meeting", meetings: [h(24 * 3)] }), now, today, settings))
      .toEqual({ action: "사전조사 담당자 배정 · 관련 과거 프로젝트로 피칭덱 정리", dueDate: "2026-12-02" });
    expect(suggestNext(deal({ column: "after" }), now, today, settings).dueDate).toBe("2026-12-02");
    expect(suggestNext(deal({ column: "won" }), now, today, settings).action).toBe("모두싸인 계약서·NDA 보내기");
    expect(suggestNext(deal({ column: "won", contractSigned: true }), now, today, settings).action).toBe("프로젝트 만들고 PM에게 인계");
  });
  it("records a completed action as mail, call or note", () => {
    expect(completedActivityType("2차 팔로업 메일 보내기")).toBe("email");
    expect(completedActivityType("문자 보내기")).toBe("call");
    expect(completedActivityType("덱 정리")).toBe("note");
  });
  it("prefixes the Notion latest status with the lost reason, replacing an old prefix", () => {
    expect(lostStatusText("cost", "2027-03-01", "예산 부족")).toBe("무산(비용) · 재연락 2027-03-01 · 예산 부족");
    expect(lostStatusText("no_reply", null, "무산(비용) · 재연락 2027-03-01 · 예산 부족")).toBe("무산(답 없음) · 예산 부족");
    expect(lostStatusText("other", null, null)).toBe("무산(기타)");
  });
});

describe("stage ↔ Notion 성사 여부", () => {
  const stages: PipelineStage[] = ["candidate", "contacted", "discussing", "won", "completed", "closed"];
  it("puts every stage in the pipeline column whose label is the Notion status the sync writes", () => {
    for (const stage of stages)
      for (const future of [true, false])
        expect(salesColumnStatus[salesColumn(stage, future)], `${stage} ${future}`).toBe(stageToStatus(stage, future));
  });
  it("splits 미팅 예정 and 미팅 후 회신 대기 by a future meeting", () => {
    expect(salesColumn("discussing", true)).toBe("meeting");
    expect(salesColumn("discussing", false)).toBe("after");
    expect(salesColumn("contacted", true)).toBe("meeting");
  });
  it("moves a card to the stage the sync reads back from Notion", () => {
    for (const column of salesColumns) expect(statusToStage(salesColumnStatus[column])).toBe(salesColumnStage[column]);
  });
});

describe("PwC X 인천국제공항공사 → PWC", () => {
  const pwc = { id: "pwc", name: "PWC", aliases: [] as string[] };
  it("merges the Notion-created company into PWC", () => {
    const plan = planNamedMerge([pwc, { id: "x", name: "PwC X 인천국제공항공사", aliases: [] }, { id: "y", name: "인천공항", aliases: [] }], "PWC", "PwC X 인천국제공항공사");
    expect(plan).toMatchObject({ kind: "merge", target: { id: "pwc" }, source: { id: "x" } });
  });
  it("only adds the alias when the Notion row already sits on PWC", () => {
    expect(planNamedMerge([pwc], "PWC", "PwC X 인천국제공항공사")).toEqual({ kind: "alias", target: pwc });
    const aliased = { ...pwc, aliases: ["PwC X 인천국제공항공사"] };
    expect(planNamedMerge([aliased], "PWC", "PwC X 인천국제공항공사")).toEqual({ kind: "done", target: aliased });
  });
  it("lets the Notion company matcher find PWC through the alias afterwards", () => {
    const companies = [{ ...pwc, aliases: ["PwC X 인천국제공항공사"] }, { id: "o", name: "인천국제공항공사", aliases: [] }];
    expect(matchCompany(nameCandidates("PwC X 인천국제공항공사"), companies)?.id).toBe("pwc");
    expect(matchCompany(nameCandidates("pwc x 인천국제공항공사 "), companies)?.id).toBe("pwc");
  });
  it("refuses when the target name is ambiguous", () => {
    expect(planNamedMerge([pwc, { id: "p2", name: "pwc", aliases: [] }], "PWC", "PwC X 인천국제공항공사").kind).toBe("missing");
  });
});
