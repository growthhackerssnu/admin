import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeBlockHtml, sanitizeSiteContent } from "./sanitize";

describe("sanitizeBoards / sanitizeFiles", () => {
  it("공지·FAQ 본문을 거르고, 모양이 다른 항목과 위험한 주소는 버린다", () => {
    const out = sanitizeSiteContent({
      boards: {
        announcements: [
          { id: "1", title: "20기 모집", date: "2026-08-09", thumbnail: "javascript:alert(1)", html: '<p onclick="x">안녕<script>a()</script></p>' },
          { id: "", title: "빈 id" },
          "junk",
        ],
        faq: [{ id: "f1", question: "[지원] 자격?", html: "<b>재학생</b>" }],
      },
      files: { briefing: { label: "20기 자료", url: "https://example.com/a.pdf" }, bad: { label: "x", url: "javascript:alert(1)" } },
    });
    expect(out.boards).toEqual({
      announcements: [{ id: "1", title: "20기 모집", date: "2026-08-09", thumbnail: null, html: "<p>안녕</p>" }],
      faq: [{ id: "f1", question: "[지원] 자격?", html: "<b>재학생</b>" }],
    });
    expect(out.files).toEqual({ briefing: { label: "20기 자료", url: "https://example.com/a.pdf" } });
  });
});

describe("홈페이지 블록 HTML 정리(저장할 때)", () => {
  it("keeps the snapshot's ordinary markup", () => {
    const html =
      '<div class="a" data-edit="true"><span style="color:#000" class="fsize16">안녕 &amp; 반가워</span><br>' +
      '<a href="https://ghsnu.com/x" target="_blank">링크</a><img src="/site/a.png" alt="">' +
      '<svg viewBox="0 0 18 18" width="18"><path d="M16 8.5H3z"/></svg></div>';
    expect(sanitizeBlockHtml(html)).toBe(
      '<div class="a" data-edit="true"><span style="color:#000" class="fsize16">안녕 &amp; 반가워</span><br>' +
        '<a href="https://ghsnu.com/x" target="_blank">링크</a><img src="/site/a.png" alt="">' +
        '<svg viewbox="0 0 18 18" width="18"><path d="M16 8.5H3z" /></svg></div>',
    );
  });

  it("keeps the INTRODUCTION circles and stats grid markup (data-ghs-motion) through a save", () => {
    const html = readFileSync(resolve(__dirname, "../../../frontend/public/site/INTRODUCTION.html"), "utf8");
    for (const motion of ["circles", "stats-grid"]) {
      const start = html.indexOf(`data-ghs-motion="${motion}"`);
      const block = html.slice(html.lastIndexOf("<div", start), html.indexOf("</div>\n", start) + 6);
      const saved = sanitizeBlockHtml(block);
      // 서버가 이름을 소문자로 쓰는 것 말고는 그대로다.
      expect(saved.replace(/ \/>/g, "/>")).toBe(
        block.replace(/<(\/?)(\w+)/g, (_, slash: string, tag: string) => `<${slash}${tag.toLowerCase()}`)
          .replace(/ (\w[\w-]*)=/g, (_, name: string) => ` ${name.toLowerCase()}=`)
          .replace(/&amp;/g, "&amp;"),
      );
    }
  });

  it("keeps allowed video iframes but drops srcdoc and others", () => {
    expect(sanitizeBlockHtml('<iframe src="//player.vimeo.com/video/1?a=1&amp;b=2" srcdoc="<script>x</script>" allowfullscreen="true"></iframe>')).toBe(
      '<iframe src="//player.vimeo.com/video/1?a=1&amp;b=2" allowfullscreen="true"></iframe>',
    );
    expect(sanitizeBlockHtml('<iframe srcdoc="<script>alert(1)</script>"></iframe>뒤')).toBe("뒤");
    expect(sanitizeBlockHtml('<iframe src="https://evil.com/"></iframe>')).toBe("");
  });

  it.each([
    ['<img src=x onerror="alert(1)">', '<img src="x">'],
    ["<img/src=x/onerror=alert(1)>", "&lt;img/src=x/onerror=alert(1)&gt;"],
    ['<a href="javascript:alert(1)">x</a>', "<a>x</a>"],
    ['<a href="&#106;ava&#x09;script&colon;alert(1)">x</a>', "<a>x</a>"],
    ['<a href=" JaVaScRiPt:alert(1)">x</a>', "<a>x</a>"],
    ['<a href="data:text/html,x">x</a>', "<a>x</a>"],
    // 속성 안의 <script>·</noscript>에서 잘려도, 남은 건 다시 쓴 태그와 글자뿐이다.
    ['<a href="data:text/html,<script>">x</a>', '&lt;a href="data:text/html,'],
    ['<img src="data:image/svg+xml,<svg onload=alert(1)>">', "<img>"],
    ["<script>alert(1)</script>본문", "본문"],
    ["<svg><animate attributeName=href to=javascript:alert(1) /><a><text>x</text></a></svg>", "<svg><a><text>x</text></a></svg>"],
    ['<svg><use href="data:image/svg+xml,..."/></svg>', "<svg></svg>"],
    ['<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>', '<img src="x">"&gt;'],
    ['<div title="a>b" onclick="x">t</div>', '<div title="a&gt;b">t</div>'],
    ["<style>*{}</style><form action=x><input name=q></form>", '<input name="q">'],
    ["<!-- <img src=x onerror=alert(1)> -->끝", "끝"],
    ["<math><mi xlink:href=javascript:alert(1)>x</mi></math>", ""],
    ["<details open ontoggle=alert(1)>", ""],
  ])("strips %s", (input, expected) => {
    expect(sanitizeBlockHtml(input)).toBe(expected);
  });

  it("only touches pages[*][*] strings", () => {
    const content = { pages: { INTRO: { "1": "<b onclick=x>굵게</b>", "2": 3 } }, members: { hidden: ["<b>"] } };
    expect(sanitizeSiteContent(content)).toEqual({ pages: { INTRO: { "1": "<b>굵게</b>" } }, members: { hidden: ["<b>"] } });
  });

  it("handles a large block quickly", () => {
    const start = Date.now();
    sanitizeBlockHtml('<div class="x" style="a:b"><span data-a="1">글자</span></div>'.repeat(20000) + "<a " + "b=c ".repeat(50000));
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
