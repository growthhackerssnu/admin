import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/hr/lib/peopleCache", () => ({ getPeopleList: vi.fn() }));

const { refundDeleteBody, refundSaveBody } = await import("./refundAccounts");

describe("refund account bodies", () => {
  it("accepts one id or a cohort's ids", () => {
    expect(refundDeleteBody.parse({ id: "refund-1" })).toEqual({ id: "refund-1" });
    expect(refundDeleteBody.parse({ ids: ["a", "b"], periodId: "p" })).toEqual({ ids: ["a", "b"], periodId: "p" });
  });

  it("rejects empty, duplicated or missing ids", () => {
    expect(refundDeleteBody.safeParse({ ids: [] }).success).toBe(false);
    expect(refundDeleteBody.safeParse({ ids: ["a", "a"] }).success).toBe(false);
    expect(refundDeleteBody.safeParse({ ids: [""] }).success).toBe(false);
    expect(refundDeleteBody.safeParse({ cohort: "20기" }).success).toBe(false);
    expect(refundDeleteBody.safeParse({}).success).toBe(false);
  });

  it("saves one account or many", () => {
    const one = refundSaveBody.parse({ name: "김가나", bankAccount: "토스 1000" });
    expect("accounts" in one).toBe(false);
    const many = refundSaveBody.parse({ accounts: [{ name: "김가나", cohort: "20기", bankAccount: "토스 1000" }] });
    expect("accounts" in many && many.accounts).toHaveLength(1);
    expect(refundSaveBody.safeParse({ accounts: [] }).success).toBe(false);
    expect(refundSaveBody.safeParse({ accounts: [{ name: "김가나", bankAccount: " " }] }).success).toBe(false);
  });
});
