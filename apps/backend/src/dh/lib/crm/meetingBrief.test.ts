import { describe, expect, it } from "vitest";
import { meetingChannelText, personRank } from "./meetingBrief";
import { interviewDmText } from "@/hr/lib/interviewBrief";

describe("아침 슬랙 알림", () => {
  it("미팅(채널): 시각순, KST 시각, 컨택 상세 링크, 참석자 태그, 사전조사 없으면 안내", () => {
    const text = meetingChannelText([
      { at: new Date("2026-12-05T06:00:00Z"), company: "B사", companyId: "b", engagementId: "eb", oneLiner: null, notionUrl: null, people: ["홍길동"] },
      { at: new Date("2026-12-05T01:30:00Z"), company: "A사", companyId: "a", engagementId: "ea", oneLiner: "핀테크", notionUrl: "https://www.notion.so/x", people: ["<@U1>", "<@U2>"] },
    ]);
    expect(text.indexOf("A사")).toBeLessThan(text.indexOf("B사"));
    expect(text).toContain("*10:30* <https://admin.ghsnu.com/dh/sales/deal?company=a&id=ea|A사> · <https://www.notion.so/x|노션> · <@U1> <@U2>");
    expect(text).toContain("B사> · 홍길동");
    expect(text.trim().endsWith("CC. <!subteam^S0BDAEGF5L6>")).toBe(true);
    expect(text).toContain("사전조사: 핀테크");
    expect(text).toContain("사전조사 아직 없음");
  });
  it("태그 순서: 팀장 → 기수 오름차순 → 이름", () => {
    const people = [
      { lead: false, cohort: "20", name: "가" },
      { lead: false, cohort: "19", name: "나" },
      { lead: true, cohort: "20", name: "다" },
      { lead: false, cohort: null, name: "라" },
    ];
    expect([...people].sort((a, b) => personRank(a).localeCompare(personRank(b), "ko")).map((p) => p.name)).toEqual(["다", "나", "가", "라"]);
  });
  it("면접: 시각·역할·지원자 링크", () => {
    const text = interviewDmText([{ at: new Date("2026-12-05T05:00:00Z"), applicantId: "x1", name: "김주형", track: "DA", role: "Lead" }]);
    expect(text).toContain("*14:00* <https://admin.ghsnu.com/hr/recruit?tab=interview&iview=applicants&a=x1|김주형> (DA) · Lead");
  });
});
