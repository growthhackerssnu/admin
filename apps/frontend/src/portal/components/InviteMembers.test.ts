import { describe, expect, it } from "vitest";
import { parseCohort, validateRow } from "./InviteMembers";

describe("invite rows", () => {
  const row = (email: string, name: string) => ({ id: 1, email, name });

  it("빈 행은 무시하고, 다 맞는 행은 오류가 없다", () => {
    expect(validateRow(row("", ""))).toBeNull();
    expect(validateRow(row("hong@gmail.com", "홍길동"))).toEqual({});
  });

  it("틀린 칸만 표시한다", () => {
    expect(validateRow(row("nope", "홍길동"))).toEqual({ email: true, name: false });
  });

  it("기수는 한 번만 받는다", () => {
    expect(parseCohort("21기")).toBe(21);
    expect(parseCohort("0")).toBeNull();
    expect(parseCohort("")).toBeNull();
  });
});
