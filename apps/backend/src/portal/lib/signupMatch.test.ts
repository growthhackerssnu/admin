import { describe, expect, it } from "vitest";
import { pickSignupPerson } from "./signupMatch";

const a = { id: "a", knownEmail: "a@example.test", claimedByMemberId: null };
const b = { id: "b", knownEmail: "b@example.test", claimedByMemberId: null };
const joined = { id: "j", knownEmail: "j@example.test", claimedByMemberId: "m1" };

describe("같은 기수 동명이인 가입", () => {
  it("한 명뿐이면 이메일이 달라도 그 사람이다", () => {
    expect(pickSignupPerson([a], { desiredEmail: "new@example.test" })).toBe(a);
  });
  it("명단 이메일과 같은 이메일이면 대소문자와 상관없이 그 사람이다", () => {
    expect(pickSignupPerson([a, b], { desiredEmail: "B@Example.test" })).toBe(b);
  });
  it("다른 이메일을 쓰면 못 가리고, 명단 이메일을 적으면 가린다", () => {
    expect(pickSignupPerson([a, b], { desiredEmail: "new@example.test" })).toBeNull();
    expect(pickSignupPerson([a, b], { desiredEmail: "new@example.test", listedEmail: "a@example.test" })).toBe(a);
  });
  it("한 명이 이미 가입했으면 남은 한 명이다", () => {
    expect(pickSignupPerson([joined, b], { desiredEmail: "new@example.test" })).toBe(b);
    expect(pickSignupPerson([joined, b], { desiredEmail: "j@example.test" })).toBe(joined);
  });
  it("틀린 명단 이메일을 적으면 짐작하지 않는다", () => {
    expect(pickSignupPerson([joined, b], { desiredEmail: "new@example.test", listedEmail: "x@example.test" })).toBeNull();
  });
});
