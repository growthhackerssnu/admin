import { describe, expect, it } from "vitest";
import { pickSenderRow } from "./messageTemplateStore";

describe("pickSenderRow", () => {
  const rows = [{ cohort: 20, name: "20기 팀장" }, { cohort: 19, name: "19기 팀장" }];

  it("인수인계 기간엔 최근 기수가 아니라 운영 기수의 팀장을 쓴다", () => {
    expect(pickSenderRow(rows, 19)?.name).toBe("19기 팀장");
  });

  it("운영 기수 팀장이 없으면 가장 최근 기수의 팀장", () => {
    expect(pickSenderRow(rows, 18)?.name).toBe("20기 팀장");
    expect(pickSenderRow([], 19)).toBeUndefined();
  });
});
