import { describe, expect, it } from "vitest";
import { codeMarkdown, notebookCells } from "./questContent";

describe("notebookCells", () => {
  it("마크다운·코드 셀과 글자 출력만 남기고 빈 셀은 뺀다", () => {
    const nb = JSON.stringify({
      cells: [
        { cell_type: "markdown", source: ["# Quest 1\n", "데이터를 불러오세요."] },
        { cell_type: "code", source: "import pandas as pd", outputs: [] },
        { cell_type: "code", source: ["df.shape"], outputs: [{ output_type: "execute_result", data: { "text/plain": ["(10, 3)"], "image/png": "AAAA" } }] },
        { cell_type: "code", source: "print(1)", outputs: [{ output_type: "stream", text: ["1\n"] }] },
        { cell_type: "code", source: "", outputs: [] },
        { cell_type: "raw", source: "무시" },
      ],
    });
    expect(notebookCells(nb)).toEqual([
      { kind: "markdown", source: "# Quest 1\n데이터를 불러오세요." },
      { kind: "code", source: "import pandas as pd" },
      { kind: "code", source: "df.shape", output: "(10, 3)" },
      { kind: "code", source: "print(1)", output: "1\n" },
    ]);
  });

  it("셀이 없으면 실패한다(원본으로 대체하게)", () => {
    expect(() => notebookCells("{}")).toThrow();
  });
});

describe("codeMarkdown", () => {
  it("코드 블록으로 감싸고, 본문의 ``` 보다 긴 울타리를 쓴다", () => {
    expect(codeMarkdown("print(1)\n", "py")).toBe("```python\nprint(1)\n```");
    expect(codeMarkdown("a\n```\nb", "txt")).toBe("````\na\n```\nb\n````");
    expect(codeMarkdown("# 제목", "md")).toBe("# 제목");
  });
});
