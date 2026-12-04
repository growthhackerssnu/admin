import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BackupProgress } from "./SlackPage";

describe("백업 진행 카드", () => {
  it("끝난 대화 비율로 %를, 지금 대화·할 일·받은 수를 보여준다", () => {
    const html = renderToStaticMarkup(
      <BackupProgress
        progress={{ phase: "messages", index: 35, total: 120, name: "#general", messages: 1234, done: 34, files: 56, step: "파일" }}
        waiting={0}
        startedAt={Date.now() - 60_000}
        doneAtStart={30}
        onStop={() => undefined}
      />,
    );
    expect(html).toContain("28%"); // 34/120
    expect(html).toContain("#general — 파일 받는 중");
    expect(html).toContain("34 / 120");
    expect(html).toContain("1,234");
    expect(html).toContain("56");
    expect(html).toContain("약 "); // 4개 끝냈고 1분 지남 → 남은 시간 어림
  });
});
