import { describe, expect, it } from "vitest";
import { buildMime } from "./gmail";

describe("buildMime", () => {
  it("encodes Korean headers, body and a PDF attachment", () => {
    const raw = buildMime(
      {
        from: { name: "Official Growth Hackers", address: "admin@ghsnu.com" },
        to: { name: "김주형", address: "csjay@snu.ac.kr" },
        subject: "[데이터 분석/모델링 산학협력 제안] 테스트",
        text: "안녕하세요\n두 번째 줄",
        attachments: [{ filename: "학회소개서.pdf", mimeType: "application/pdf", content: Buffer.from("%PDF-1.4 test") }],
      },
      "B",
    );
    expect(raw).toContain("From: Official Growth Hackers <admin@ghsnu.com>");
    expect(raw).toContain(`To: =?UTF-8?B?${Buffer.from("김주형").toString("base64")}?= <csjay@snu.ac.kr>`);
    expect(raw).toContain(`Subject: =?UTF-8?B?${Buffer.from("[데이터 분석/모델링 산학협력 제안] 테스트").toString("base64")}?=`);
    expect(raw).toContain('Content-Type: multipart/mixed; boundary="B"');
    expect(raw).toContain(Buffer.from("안녕하세요\r\n두 번째 줄").toString("base64"));
    expect(raw).toContain(`filename*=UTF-8''${encodeURIComponent("학회소개서.pdf")}`);
    expect(raw).toContain(Buffer.from("%PDF-1.4 test").toString("base64"));
    expect(raw.trimEnd().endsWith("--B--")).toBe(true);
  });
  it("sends plain text when there is no attachment", () => {
    const raw = buildMime({ from: { name: "GH", address: "a@b.c" }, to: { address: "x@y.z" }, subject: "hi", text: "hello" });
    expect(raw).not.toContain("multipart");
    expect(raw).toContain("To: x@y.z");
  });
});
