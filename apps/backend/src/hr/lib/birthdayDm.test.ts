import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("./slack", () => ({ slackApi: vi.fn() }));
vi.mock("./birthdays", () => ({ todaysBirthdays: vi.fn() }));
import { birthdayDmText } from "./birthdayDm";

describe("birthdayDmText", () => {
  it("멘션을 '님'으로 잇는다", () => {
    expect(birthdayDmText(["<@U1>"])).toBe(":birthday: 오늘은 <@U1>님의 생일이에요! 축하의 한마디 건네 보세요 :tada:");
    expect(birthdayDmText(["<@U1>", "홍길동"])).toContain("<@U1>님, 홍길동님의 생일");
  });
});
