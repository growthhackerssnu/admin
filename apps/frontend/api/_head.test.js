import { describe, expect, it } from "vitest";
import { injectMeta } from "./_head.js";

const TEMPLATE =
  '<html><head>\n<title>MEMBERS | Growth Hackers in SNU</title>\n<link rel="canonical" href="https://ghsnu.com/x">\n<link rel="stylesheet" href="a.css">\n</head><body></body></html>';

describe("site detail head", () => {
  it("replaces the template title and adds description, canonical and OG once", () => {
    const html = injectMeta(
      TEMPLATE,
      { title: '홍길동 | 서울대학교 Growth Hackers 19기 "PR"팀장', description: "설명 <b>", image: null, path: "/member-view?id=m-1&x=1" },
      "profile",
    );
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).toContain("<title>홍길동 | 서울대학교 Growth Hackers 19기 &quot;PR&quot;팀장</title>");
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain('<link rel="canonical" href="https://ghsnu.com/member-view?id=m-1&amp;x=1">');
    expect(html).toContain('<meta name="description" content="설명 &lt;b&gt;">');
    expect(html).toContain('<meta property="og:type" content="profile">');
    expect(html).toContain('<meta property="og:image" content="https://ghsnu.com/site/assets/favicon.png">');
    expect(html).toContain('<link rel="stylesheet" href="a.css">');
  });

  it("marks a missing item noindex and leaves the rest alone", () => {
    const html = injectMeta(TEMPLATE, null);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain("<title>MEMBERS | Growth Hackers in SNU</title>");
  });
});
