import { describe, expect, it } from "vitest";
import { claimBudgetPeriod, claimCategory } from "./shared";
import type { FinanceOverview } from "./types";

const past = { id: "2026-2h", isPast: true };
const current = { id: "2027-1h", isPast: false };

describe("청구서를 지급할 반기 예산", () => {
  it("지난 임기를 보고 있으면 그 임기 예산이다", () => {
    expect(claimBudgetPeriod(past, "2027-1h", null)).toBe("2026-2h");
  });
  it("지금 임기를 보고 있으면 청구서에 정해진 반기 그대로다", () => {
    expect(claimBudgetPeriod(current, "2027-1h", null)).toBe("2027-1h");
    expect(claimBudgetPeriod(current, "2026-2h", null)).toBe("2026-2h");
  });
  it("칩으로 직접 고른 반기가 먼저고, 임기를 바꾸면 다시 화면을 따른다", () => {
    const picked = { view: "2026-2h", periodId: "2027-1h" };
    expect(claimBudgetPeriod(past, "2027-1h", picked)).toBe("2027-1h");
    expect(claimBudgetPeriod(past, "2027-1h", { ...picked, view: "2027-1h" })).toBe("2026-2h");
  });
});

describe("반기를 옮길 때 예산 항목", () => {
  const node = (id: string, name: string) => ({ id, name, kind: "expense", parentId: null });
  const data = { period: { id: "2026-2h" }, budgetTree: [node("a", "신년회"), node("b", "기타"), node("c", "기타")] } as unknown as FinanceOverview;
  const claim = (bucket: string) => ({ periodId: "2027-1h", bucket, budgetNodeId: "next" });
  it("같은 이름의 항목이 하나면 잇고, 없거나 여럿이면 비운다", () => {
    expect(claimCategory(data, claim("신년회"))).toEqual({ bucket: "신년회", budgetNodeId: "a" });
    expect(claimCategory(data, claim("기타"))).toEqual({ bucket: "", budgetNodeId: undefined });
    expect(claimCategory(data, claim("미분류"))).toEqual({ bucket: "", budgetNodeId: undefined });
  });
});
