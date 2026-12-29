import { describe, expect, it } from "vitest";
import { pickInviteEntry, pickSignupPerson } from "./signupMatch";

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

describe("일괄 초대할 사람을 명단에서 찾기", () => {
  const who = { cohortNormalized: "20", nameNormalized: "홍길동" };
  const open = { ...a, ...who };
  const other = { ...b, ...who };
  const member = { ...joined, ...who };
  const invite = (email: string, patch = {}) => ({ email, ...who, ...patch });

  it("이메일이 같으면 이름·기수가 달라도 그 사람이다", () => {
    expect(pickInviteEntry([open, other], invite("B@Example.test", { nameNormalized: "길동" }), [])).toBe(other);
    expect(pickInviteEntry([open, member], invite("j@example.test"), [])).toBe(member);
  });
  it("이메일이 달라도 기수·이름이 같은 미가입자가 한 명이면 그 사람이다", () => {
    expect(pickInviteEntry([open, member], invite("new@example.test"), [])).toBe(open);
    expect(pickInviteEntry([open], invite("new@example.test", { cohortNormalized: "21" }), [])).toBeNull();
  });
  it("미가입 동명이인이 여럿이면 짐작하지 않는다", () => {
    expect(pickInviteEntry([open, other], invite("new@example.test"), [])).toBe("ambiguous");
  });
  it("이미 가입한 동명이인에게는 연결하지 않는다", () => {
    expect(pickInviteEntry([member], invite("new@example.test"), [])).toBeNull();
  });
  it("같이 초대하는 다른 사람의 줄은 가로채지 않는다", () => {
    expect(pickInviteEntry([open], invite("new@example.test"), ["new@example.test", "a@example.test"])).toBeNull();
  });
});
