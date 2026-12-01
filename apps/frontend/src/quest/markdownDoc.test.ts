import { describe, expect, it } from "vitest";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { fromDoc, toDoc } from "./markdownDoc";

// 위치 정보를 뺀 마크다운 구조(같으면 화면도 같다)
const shape = (md: string) =>
  JSON.parse(JSON.stringify(fromMarkdown(md, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }), (k, v) => (k === "position" ? undefined : v)));

const SAMPLE = `# 2026 DA 서류 문제

아래 데이터를 보고 **질문 1~3**에 답하세요. *시간은 90분*입니다.
줄바꿈 없이 이어지는 문장 · \`pandas\`를 써도 됩니다.

## 데이터

| 열 | 뜻 |
| --- | --- |
| user_id | 사용자 *번호* |
| ts | 시각 |

![그래프](att:3f2c-11)

1. 첫 문제 — [참고 링크](https://example.com/a?b=c)
   - 하위 조건 ~~지운 것~~
   - [x] 이미 한 것
2. 둘째 문제\\
   줄을 바꾼 둘째 줄

- [ ] 할 일

> 인용 한 문단

\`\`\`python
import pandas as pd
df = pd.read_csv("a.csv")
\`\`\`

---

<details><summary>HTML</summary>정답</details>

> 여러 문단 인용
>
> 둘째 문단

본문에 낀 ![작은 그림](https://x/y.png) 그림
`;

describe("markdownDoc", () => {
  it("keeps the markdown meaning through the editor and settles after one save", () => {
    const once = fromDoc(toDoc(SAMPLE));
    expect(shape(once)).toEqual(shape(SAMPLE));
    expect(fromDoc(toDoc(once))).toBe(once);
  });

  it("keeps what the editor cannot handle as raw markdown, byte for byte", () => {
    const doc = toDoc(SAMPLE);
    const kept: string[] = [];
    doc.forEach((n) => n.type.name === "kept" && kept.push(n.attrs.data as string));
    expect(kept).toEqual(["<details><summary>HTML</summary>정답</details>", "> 여러 문단 인용\n>\n> 둘째 문단", "본문에 낀 ![작은 그림](https://x/y.png) 그림"]);
    expect(fromDoc(doc)).toContain("> 여러 문단 인용\n>\n> 둘째 문단");
  });

  it("handles empty and loose lists", () => {
    expect(fromDoc(toDoc(""))).toBe("");
    const loose = "- 하나\n\n- 둘\n";
    expect(shape(fromDoc(toDoc(loose)))).toEqual(shape(loose));
    const start = "3. 셋\n4. 넷\n";
    expect(fromDoc(toDoc(start))).toBe(start);
  });
});
