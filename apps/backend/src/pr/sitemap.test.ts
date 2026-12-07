import { describe, expect, it } from "vitest";
import { buildSitemap, SITEMAP_PAGES } from "./sitemap";

describe("site sitemap", () => {
  it("lists the top pages, then visible projects and members by their canonical address", () => {
    const xml = buildSitemap({
      projects: [{ id: "p-1", hidden: false }, { id: "p-2", hidden: true }],
      people: [{ id: "m-1", hidden: false }],
    });
    expect(xml).toContain("<loc>https://ghsnu.com/</loc>");
    expect(xml).toContain("<loc>https://ghsnu.com/project-view?id=p-1</loc>");
    expect(xml).not.toContain("p-2");
    expect(xml).toContain("<loc>https://ghsnu.com/member-view?id=m-1</loc>");
    expect(xml.match(/<url>/g)).toHaveLength(SITEMAP_PAGES.length + 2);
  });
});
