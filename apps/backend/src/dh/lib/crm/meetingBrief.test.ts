import { describe, expect, it } from "vitest";
import { meetingDmText } from "./meetingBrief";
import { interviewDmText } from "@/hr/lib/interviewBrief";

describe("아침 슬랙 DM", () => {
  it("미팅: 시각순, KST 시각, 컨택 상세 링크, 사전조사 없으면 안내", () => {
    const text = meetingDmText([
      { at: new Date("2026-12-05T06:00:00Z"), company: "B사", companyId: "b", engagementId: "eb", oneLiner: null, notionUrl: null },
      { at: new Date("2026-12-05T01:30:00Z"), company: "A사", companyId: "a", engagementId: "ea", oneLiner: "핀테크", notionUrl: "https://www.notion.so/x" },
    ]);
    expect(text.indexOf("A사")).toBeLessThan(text.indexOf("B사"));
    expect(text).toContain("*10:30* <https://admin.ghsnu.com/dh/sales/deal?company=a&id=ea|A사> · <https://www.notion.so/x|노션>");
    expect(text).toContain("사전조사: 핀테크");
    expect(text).toContain("사전조사 아직 없음");
  });
  it("면접: 시각·역할·지원자 링크", () => {
    const text = interviewDmText([{ at: new Date("2026-12-05T05:00:00Z"), applicantId: "x1", name: "김주형", track: "DA", role: "Lead" }]);
    expect(text).toContain("*14:00* <https://admin.ghsnu.com/hr/recruit?tab=interview&iview=applicants&a=x1|김주형> (DA) · Lead");
  });
});
