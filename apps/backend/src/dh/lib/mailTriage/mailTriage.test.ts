import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { parseMessage, htmlToText, emailOf } = await import("./parse");
const { slackText } = await import("./index");

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

describe("mail triage", () => {
  const message = {
    id: "m1",
    threadId: "t1",
    internalDate: String(Date.UTC(2026, 11, 2, 10, 6)),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: "김담당 <kim@corp.com>" },
        { name: "To", value: "admin@ghsnu.com" },
        { name: "Subject", value: "Re: [데이터 분석/모델링 산학협력 제안] 미팅 일정" },
      ],
      parts: [
        { mimeType: "text/html", body: { data: b64("<p>안녕하세요 <b>여재욱</b> 팀장님</p><p>다음 주 &lt;화&gt; 가능합니다</p>") } },
        { mimeType: "application/pdf", filename: "제안서.pdf", body: { attachmentId: "a" } },
      ],
    },
  };

  it("reads sender, subject, html body and attachment names", () => {
    const mail = parseMessage(message);
    expect(mail.subject).toContain("미팅 일정");
    expect(mail.text).toBe("안녕하세요 여재욱 팀장님\n다음 주 <화> 가능합니다");
    expect(mail.attachments).toEqual(["제안서.pdf"]);
    expect(emailOf(mail.from)).toBe("kim@corp.com");
  });

  it("prefers text/plain and decodes EUC-KR", () => {
    const euckr = Buffer.from([0xbe, 0xc8, 0xb3, 0xe7]).toString("base64url"); // "안녕"
    const mail = parseMessage({
      ...message,
      payload: { mimeType: "text/plain", headers: [{ name: "Content-Type", value: 'text/plain; charset="euc-kr"' }], body: { data: euckr } },
    });
    expect(mail.text).toBe("안녕");
  });

  it("posts the original with the @dhm mention, a Gmail link and escaped text", () => {
    const text = slackText(parseMessage(message), "admin@ghsnu.com");
    expect(text.startsWith("<!subteam^S0BDAEGF5L6> 수주 관련 메일")).toBe(true);
    expect(text).toContain("#all/t1|Gmail에서 열기>");
    expect(text).toContain("&lt;화&gt;");
    expect(text).toContain("*첨부* 제안서.pdf");
    expect(text).toContain("12. 02. (수) 19:06");
  });

  it("turns html into readable text", () => {
    expect(htmlToText("<ul><li>a</li><li>b</li></ul><br>c")).toBe("• a\n• b\n\nc");
  });
});
