import { describe, expect, it } from "vitest";
import { BANK_LIST, joinBank, splitBank } from "./bank";

const read = (text: string) => {
  const { bank, rest } = splitBank(text);
  return [bank?.name ?? null, rest];
};

describe("splitBank", () => {
  it.each([
    ["신한 110000000000", "신한은행", "110000000000"],
    ["국민 000000-00-000000", "국민은행", "000000-00-000000"],
    ["KB국민은행 000000", "국민은행", "000000"],
    ["토스뱅크 1000-0000-0000", "토스뱅크", "1000-0000-0000"],
    ["토스1000-0000-0000", "토스뱅크", "1000-0000-0000"],
    ["1000-0000-0000 (토스)", "토스뱅크", "1000-0000-0000"],
    ["카카오뱅크 3333-00-0000000 홍길동", "카카오뱅크", "3333-00-0000000 홍길동"],
    ["케이뱅크 100-000-000000", "케이뱅크", "100-000-000000"],
    ["NH농협 302-0000-0000-00", "농협은행", "302-0000-0000-00"],
    ["IBK기업은행 010-000000", "기업은행", "010-000000"],
    ["SC제일은행 000-00", "SC제일은행", "000-00"],
  ])("%s", (text, bank, rest) => expect(read(text)).toEqual([bank, rest]));

  it("은행이 아니거나 모르면 그대로 둔다", () => {
    for (const text of ["토스증권 000-00", "000-00 김하나", "000-00", "예시은행 000-00", "신한"])
      expect(read(text)).toEqual([null, text]);
  });

  it("고른 은행 이름으로 저장하면 다시 같은 은행으로 읽힌다", () => {
    for (const { name } of BANK_LIST) expect(read(joinBank(name, "110-00-0000"))).toEqual([name, "110-00-0000"]);
  });

  it("은행 없이 번호만 적으면 저장하지 않는다", () => {
    expect(joinBank("", "110-00")).toBe("");
    expect(joinBank("신한은행", " ")).toBe("");
    expect(joinBank("", "토스증권 110-00")).toBe("토스증권 110-00");
  });
});
