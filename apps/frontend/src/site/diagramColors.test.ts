import { describe, expect, it } from "vitest";
// @ts-expect-error 홈페이지가 그대로 내려받는 JS 파일이라 타입이 없다
import { ghColors } from "../../public/site/assets/diagram.js";

describe("ghColors", () => {
  it("turns coloured boxes navy with readable text", () => {
    expect(ghColors("flowchart LR\n  style C fill:#ff6b6b,stroke:#c92a2a,color:#000")).toBe(
      "flowchart LR\n  style C fill:#01397c,stroke:#01397c,color:#ffffff",
    );
    expect(ghColors("classDef a fill:#fff3bf;")).toBe("classDef a fill:#e6edf6,color:#01274f");
    expect(ghColors("classDef a fill:orange,color:black")).toBe("classDef a fill:#01397c,color:#ffffff");
  });

  it("keeps white and grey, node text, and code without colours", () => {
    for (const code of ["classDef a fill:#fff,stroke:#ddd,color:#111", "flowchart LR\n  A[이슈 #123] --> B[#ff0000]"]) expect(ghColors(code)).toBe(code);
  });

  it("replaces a chosen theme", () => {
    expect(ghColors('%%{init: {"theme": "forest"}}%%')).toBe('%%{init: {"theme": "base"}}%%');
  });
});
