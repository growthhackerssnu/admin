import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SRCDOC } from "./pyRunner";

// srcdoc iframe은 admin의 CSP를 물려받는다. 안쪽 인라인 스크립트를 고치면 vercel.json의 해시도 바꿔야 파이썬 실행기가 돈다.
describe("pyRunner CSP", () => {
  it("srcdoc 인라인 스크립트 해시가 vercel.json CSP에 있다", () => {
    const vercel = JSON.parse(readFileSync(resolve(__dirname, "../../../../vercel.json"), "utf8"));
    const csp: string = vercel.headers[0].headers.find((h: { key: string }) => h.key === "Content-Security-Policy").value;
    const inline = [...SRCDOC.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(inline.length).toBeGreaterThan(0);
    for (const s of inline) expect(csp).toContain(`'sha256-${createHash("sha256").update(s).digest("base64")}'`);
  });
});
