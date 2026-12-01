import { describe, expect, it } from "vitest";
import { antdTheme } from "./antd-theme";

describe("antdTheme", () => {
  it("경고 바탕은 탁한 올리브가 아니라 흰 바탕에 가까운 옅은 색이다", () => {
    expect(antdTheme(false).token?.colorWarningBg).toBe("#f4f1eb");
    expect(antdTheme(true).token?.colorWarningBg).toMatch(/^#[0-9a-f]{6}$/);
  });
});
