import { describe, expect, it } from "vitest";
import { injectFaq, injectMeta } from "./_head.js";

const TEMPLATE =
  '<html><head>\n<title>MEMBERS | Growth Hackers in SNU</title>\n<link rel="canonical" href="https://ghsnu.com/x">\n<link rel="stylesheet" href="a.css">\n</head><body>\n<h1 class="ghs-h1">Growth Hackers 학회원</h1></body></html>';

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

describe("member detail person", () => {
  it("puts the member's own photo and Person data in the first HTML", () => {
    const tpl = '<html><head><title>x</title></head><body><div data-linked="member-body"><div><img src="https://a/old.jpg" alt="old.JPG" class="img-responsive"></div></div><img src="https://a/other.jpg" alt="x"></body></html>';
    const html = injectMeta(
      tpl,
      { title: "최서현 | 서울대학교 Growth Hackers 19대 PR팀장", description: "설명</script>", image: "https://p/hr-profile-photos/x.jpg", path: "/member-view?id=m" },
      "profile",
    );
    expect(html).toContain('<img src="https://p/hr-profile-photos/x.jpg" alt="최서현" class="img-responsive">');
    expect(html).not.toContain("old.jpg");
    expect(html).toContain('<img src="https://a/other.jpg" alt="x">');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
    expect(ld).toMatchObject({ "@type": "Person", name: "최서현", image: "https://p/hr-profile-photos/x.jpg", url: "https://ghsnu.com/member-view?id=m" });
    expect(ld.description).toBe("설명</script>");
  });

  it("puts the item's own heading in the hidden h1", () => {
    const html = injectMeta(
      TEMPLATE,
      { title: "A&B | 회사 프로젝트 · 소개 | 서울대학교 Growth Hackers", description: "d", image: null, path: "/project-view?id=p" },
      "article",
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="ghs-h1">A&amp;B | 회사 프로젝트 · 소개</h1>');
  });

  it("keeps the template h1 for a missing item", () => {
    expect(injectMeta(TEMPLATE, null)).toContain('<h1 class="ghs-h1">Growth Hackers 학회원</h1>');
  });
});

describe("structured data", () => {
  const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

  it("adds a CreativeWork naming the company to a project page", () => {
    const html = injectMeta(
      TEMPLATE,
      {
        title: "코인원 프로젝트 · 이탈 예측 | 서울대학교 Growth Hackers",
        description: "설명",
        image: "https://p/thumb.jpg",
        path: "/project-view?id=p",
        project: { company: "코인원", year: 2026 },
      },
      "article",
    );
    const [work] = ld(html);
    expect(work).toMatchObject({
      "@type": "CreativeWork",
      name: "코인원 프로젝트 · 이탈 예측",
      url: "https://ghsnu.com/project-view?id=p",
      image: "https://p/thumb.jpg",
      creator: { "@id": "https://ghsnu.com/#organization" },
      about: { "@type": "Organization", name: "코인원" },
      dateCreated: "2026",
    });
  });

  it("adds no project data to an announcement", () => {
    const html = injectMeta(TEMPLATE, { title: "공지 | 서울대학교 Growth Hackers", description: "d", image: null, path: "/ANNOUNCEMENT?id=1" }, "article");
    expect(ld(html)).toHaveLength(0);
  });

  it("turns the FAQ into FAQPage data and skips an empty list", () => {
    const html = injectFaq(TEMPLATE, [{ question: "지원 자격은?", answer: "재학생 </script> 휴학생" }]);
    const [page] = ld(html);
    expect(page["@type"]).toBe("FAQPage");
    expect(page.mainEntity).toEqual([{ "@type": "Question", name: "지원 자격은?", acceptedAnswer: { "@type": "Answer", text: "재학생 </script> 휴학생" } }]);
    expect(injectFaq(TEMPLATE, [])).toBe(TEMPLATE);
    expect(injectFaq(TEMPLATE, undefined)).toBe(TEMPLATE);
  });
});
