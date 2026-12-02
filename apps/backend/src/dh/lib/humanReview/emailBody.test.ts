import { describe, expect, it } from "vitest";
import { withSignature } from "./emailBody";

const body = "안녕하세요.\n\n감사합니다.\n\nGrowth Hackers 대외협력팀장 여재욱 드림\n\n메일: contact@ghsnu.com\n전화: 010-0000-0000\n";
const signature = '<div><b>여재욱</b> Jaewook Yeo<br>대외협력팀장<br>M. 010-4757-3987</div>';

describe("withSignature", () => {
  it("replaces the trailing contact lines with the Gmail signature of the current lead", () => {
    const out = withSignature(body, signature, "여재욱");
    expect(out.text).not.toContain("메일: contact@ghsnu.com");
    expect(out.text).toContain("여재욱 드림");
    expect(out.text).toContain("M. 010-4757-3987");
    expect(out.html).toContain(signature);
    expect(out.html).toContain("여재욱 드림");
  });
  it("keeps the plain signature when the Gmail one is someone else's or missing", () => {
    expect(withSignature(body, signature, "조영서")).toEqual({ text: body });
    expect(withSignature(body, null, "여재욱")).toEqual({ text: body });
  });
  it("escapes the draft in html", () => {
    expect(withSignature("a <b> & c", signature, "여재욱").html).toContain("a &lt;b&gt; &amp; c");
  });
});
