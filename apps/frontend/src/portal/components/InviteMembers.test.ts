import { describe, expect, it } from "vitest";
import { parseInvitees, validateRow } from "./InviteMembers";

describe("invite rows", () => {
  const row = (email: string, name: string, cohort: string) => ({ id: 1, email, name, cohort });

  it("빈 행은 무시하고, 다 맞는 행은 오류가 없다", () => {
    expect(validateRow(row("", "", ""))).toBeNull();
    expect(validateRow(row("hong@gmail.com", "홍길동", "21"))).toEqual({});
    expect(validateRow(row("hong@gmail.com", "홍길동", "21기"))).toEqual({});
  });

  it("틀린 칸만 표시한다", () => {
    expect(validateRow(row("nope", "홍길동", "0"))).toEqual({ email: true, name: false, cohort: true });
  });

  it("붙여넣은 탭·쉼표 줄을 사람으로 나눈다", () => {
    expect(parseInvitees("a@b.co\t김\t3\nbad").people).toEqual([{ email: "a@b.co", name: "김", cohort: 3 }]);
  });
});
