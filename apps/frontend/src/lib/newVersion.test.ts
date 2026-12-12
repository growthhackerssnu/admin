import { describe, expect, it } from "vitest";
import { scriptChanged } from "./newVersion";

describe("scriptChanged", () => {
  const html = (name: string) => `<script type="module" crossorigin src="/assets/${name}.js"></script>`;
  it("detects a new main script", () => {
    expect(scriptChanged("/assets/index-old1.js", html("index-new2"))).toBe(true);
    expect(scriptChanged("/assets/index-same.js", html("index-same"))).toBe(false);
  });
  it("ignores dev server and odd responses", () => {
    expect(scriptChanged(null, html("index-new2"))).toBe(false);
    expect(scriptChanged("/assets/index-old1.js", "<html>error</html>")).toBe(false);
  });
});
