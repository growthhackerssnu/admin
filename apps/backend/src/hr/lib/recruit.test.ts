import { describe, expect, it } from "vitest";
import { percent, senderName, summarize, type SettingView } from "./recruit";

const setting: SettingView = {
  cohort: 21,
  saved: true,
  interviewCount: null,
  scorePassCount: null,
  totalSelect: null,
  documentWeight: 40,
  interviewWeight: 60,
  documentCriteria: [{ id: "a", name: "논리", max: 10 }, { id: "b", name: "코드", max: 10 }],
  interviewCriteria: [{ id: "c", name: "태도", max: 5 }],
};

describe("지원자 점수", () => {
  it("채점자 점수를 100점 만점으로, 지운 항목은 버리고 만점을 넘으면 만점", () => {
    expect(percent({ a: 8, b: 6, old: 100 }, setting.documentCriteria)).toBe(70);
    expect(percent({ a: 30 }, setting.documentCriteria)).toBe(50);
    expect(percent({}, setting.documentCriteria)).toBeNull();
  });
  it("단계별 채점자 평균과 비중으로 최종 점수, 한 단계가 없으면 최종 없음", () => {
    const rows = [
      { stage: "서류", scores: { a: 10, b: 10 } },
      { stage: "서류", scores: { a: 5, b: 5 } },
    ];
    expect(summarize(rows, setting)).toMatchObject({ document: { average: 75, graders: 2 }, interview: { average: null }, final: null });
    const all = [...rows, { stage: "면접", scores: { c: 5 } }];
    expect(summarize(all, setting).final).toBe(75 * 0.4 + 100 * 0.6);
    expect(summarize(rows, { ...setting, interviewWeight: 0 }).final).toBe(75);
  });
  it("보낸 사람 이름", () => {
    expect(senderName('"홍길동" <hong@snu.ac.kr>')).toBe("홍길동");
    expect(senderName("hong@snu.ac.kr")).toBe("hong");
  });
});
