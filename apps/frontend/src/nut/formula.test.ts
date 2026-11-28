import { describe, expect, it } from "vitest";
import { asUnitPrice, chainToExpression, checkFormula, evaluate, parseChain } from "./formula";

const values = new Map([
  ["summer-participants", 13],
  ["summer-teams", 3],
  ["usd", 1_400],
]);

describe("계산식 만들기 ↔ 저장 형식", () => {
  it("값·연산을 이은 식은 만들기로 읽고, 다시 같은 식으로 저장한다", () => {
    for (const expression of ["80000 * summer-participants", "260000 * summer-teams + 100000", "12.5 * usd / 2 - 3"]) {
      const chain = parseChain(expression);
      expect(chain).not.toBeNull();
      expect(chainToExpression(chain!)).toBe(expression);
    }
    expect(parseChain("80000*summer-participants")).toEqual({
      first: { type: "number", value: 80000 },
      rest: [{ op: "*", term: { type: "param", id: "summer-participants" } }],
    });
  });

  it("괄호·함수·단항 마이너스가 있으면 만들기로 나타낼 수 없다(고급 편집)", () => {
    expect(parseChain("30000 * (hr-19 * 2 + hr-20)")).toBeNull();
    expect(parseChain("round(8.75 * 1500)")).toBeNull();
    expect(parseChain("-3 * usd")).toBeNull();
    expect(parseChain("usd *")).toBeNull();
    expect(parseChain("usd $ 2")).toBeNull();
  });

  it("단가 × 수량 모양만 단가 입력으로 연다", () => {
    expect(asUnitPrice(parseChain("80000 * summer-participants"))).toEqual({
      price: 80000,
      quantity: { type: "param", id: "summer-participants" },
    });
    expect(asUnitPrice(parseChain("5000 * 4"))).toEqual({ price: 5000, quantity: { type: "number", value: 4 } });
    expect(asUnitPrice(parseChain("summer-teams * 80000"))).toBeNull();
    expect(asUnitPrice(parseChain("80000 * summer-teams + 1"))).toBeNull();
  });
});

describe("계산식 확인", () => {
  it("서버와 같은 우선순위·함수로 계산한다", () => {
    expect(evaluate("260000 * summer-teams + 100000", values)).toBe(880_000);
    expect(evaluate("round(8.75 * 1500 * (summer-teams * 4.5 + 13 * 3) / 10000) * 10000", values)).toBe(690_000);
    expect(evaluate("max(1, summer-teams) - -2", values)).toBe(5);
  });

  it("없는 이름은 모두 한 번에 한글로 알려준다", () => {
    expect(checkFormula("summer-participant * usdd + usdd", values)).toEqual({
      error: "설정에 없는 이름이 있습니다: summer-participant, usdd. '설정' 탭에 있는 기준만 쓸 수 있습니다.",
    });
  });

  it("문법 오류도 메시지로 돌려준다", () => {
    expect(checkFormula("usd * (2 + 3", values)).toEqual({ error: "계산식에 ')'가 빠졌습니다." });
    expect(checkFormula("usd / 0", values)).toEqual({ error: "0으로 나눌 수 없습니다." });
    expect(checkFormula("usd $ 2", values)).toEqual({ error: "계산식에 쓸 수 없는 글자가 있습니다: $" });
    expect(checkFormula("80000 * summer-participants", values)).toEqual({ value: 1_040_000 });
  });
});
