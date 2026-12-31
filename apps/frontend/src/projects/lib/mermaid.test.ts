import { describe, expect, it } from "vitest";
import { isMermaid } from "./mermaid";

describe("머메이드 코드 블록 가르기", () => {
  it("설정·주석·머리말 뒤의 다이어그램 종류를 알아본다", () => {
    expect(isMermaid('%%{init: {"theme": "base", "flowchart": {"nodeSpacing": 20}}}%%\nflowchart LR\n  A --> B')).toBe(true);
    expect(isMermaid("---\ntitle: 흐름\n---\n%% 메모\nstateDiagram-v2\n  [*] --> A")).toBe(true);
    expect(isMermaid("graph TD\nA-->B")).toBe(true);
    expect(isMermaid("sequenceDiagram\n  A->>B: 안녕")).toBe(true);
  });
  it("보통 코드는 그대로 둔다", () => {
    expect(isMermaid("graph = build()\n")).toBe(true); // 그리지 못하면 코드로 돌아간다
    expect(isMermaid("graphql { me }")).toBe(false);
    expect(isMermaid("SELECT * FROM flowchart")).toBe(false);
    expect(isMermaid("")).toBe(false);
  });
});
