import { describe, expect, it } from "vitest";
import { projectLineOf } from "./shared";

// 서버 projectLineSpend와 같은 규칙: 예산의 프로젝트 하위 줄을 눌러 거래 내역을 좁힐 때 쓴다.
describe("projectLineOf", () => {
  const lines = [
    { name: "인포시즈", contractId: "c1", group: "4Q 비정규 프로젝트 인건비" },
    { name: "26-W 방학 프로젝트" },
  ];
  it("이은 계약, 없으면 내용 속 이름(하나만 맞을 때)", () => {
    expect(projectLineOf({ contractId: "c1", detail: "용역비" }, lines)).toBe(lines[0]);
    expect(projectLineOf({ detail: "인포시즈 용역비 (가나다, 2)" }, lines)).toBe(lines[0]);
    expect(projectLineOf({ detail: "계좌 이체" }, lines)).toBeNull();
    expect(projectLineOf({ detail: "A B" }, [{ name: "A" }, { name: "A B" }])).toBeNull();
  });
});
