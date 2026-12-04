import { describe, expect, it } from "vitest";
import { blocksToText, redactContacts } from "./projects";

describe("redactContacts", () => {
  it("이메일·휴대폰·일반 전화를 가린다", () => {
    expect(redactContacts("| 홍길동 | hong@example.com | 010-0000-0000 |")).toBe("| 홍길동 | [이메일] | [전화] |");
    expect(redactContacts("02-123-4567, 01012345678, +82 10-1234-5678")).toBe("[전화], [전화], [전화]");
  });
  it("숫자 결과(정확도·연도)는 그대로 둔다", () => {
    expect(redactContacts("정확도 0.8123, 2026년 3분기, 1,234명")).toBe("정확도 0.8123, 2026년 3분기, 1,234명");
  });
});

describe("blocksToText", () => {
  it("제목·목록·표를 글자로", () => {
    const text = blocksToText([
      { type: "heading_2", richText: [{ text: "문제 정의", href: null }] },
      { type: "bulleted_list_item", richText: [{ text: "이탈 예측", href: null }] },
      { type: "table", rows: [[[{ text: "a", href: null }], [{ text: "b", href: null }]]] },
    ]);
    expect(text).toBe("## 문제 정의\n- 이탈 예측\n| a | b |");
  });
});
